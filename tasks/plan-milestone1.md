# Plan — Milestone 1: Walking Skeleton

Status: Ready to build
Date: 2026-07-05
Owner: justinwong2
Source: `cognitive-fingerprint-design-doc.md` §16 (M1), §8, §10; `docs/API.md`, `docs/SCHEMAS.md`, `docs/CONFIGURATION.md`, `docs/DATA_GOVERNANCE.md`

## 1. Goal

One thin vertical slice through the whole architecture, minimal features, to de-risk
the two scariest unknowns first: **global input hooks inside Electron** and the
**end-to-end capture → API → Postgres → view pipeline**.

**Done when:** typing on the real machine produces a real daily feature vector in
Postgres, visible on a page inside the Electron app, with a manual button that
finalizes the current session, re-rolls today's vector, and pushes it live.

## 2. Locked decisions (from the M1 grilling session)

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Global hook library | **`uiohook-napi`** | One native module streams keyboard + mouse with timestamps; matches design §8/§10; avoids two failure surfaces. |
| 2 | Text boundary | **Keycodes transient only; no text string ever assembled** | M1 is "timing only" (§16). Keycodes are seen in-memory to compute timing, count keys, and detect backspace/delete — never concatenated into text. |
| 3 | Password-field exclusion | **Deferred, bundled with the future text buffer** | Buffering text forces sensitive-field exclusion (local ≠ safe: crash dumps, pagefile, logs, trust story). Nothing in M1 consumes a buffer, so M1 assembles no text and the exclusion work is scoped to the later linguistic/embedding milestone. Capture layer exposes a clean seam so the buffer + embedder + exclusion drop in together. |
| 4 | Day-state store | **JSON file in Electron `userData`, keyed by local date** | Survives mid-day restart, no extra native module, trivial to inspect/reset for demos, tiny volume. |
| 5 | Upload trigger | **Manual flush button + low-frequency periodic timer** | Manual button drives the live demo beat; timer makes it behave like a real client. |
| 6 | API persistence | **JSONB `feature_groups` + typed top-level columns; `create_all`** | Matches evolving `schema_version` design and the `docker compose down -v` + reseed workflow. Proper migrations (Alembic + selective normalization) come **after** the schema freezes — logged as roadmap, not M1. |
| 7 | Ingestion auth | **Enforce `INGESTION_AUTH_SECRET` bearer token now** | Env var + secret already exist in config/compose; ~15 lines; avoids a retrofit and an open endpoint. |
| 8 | Dashboard surface | **Rendered in the Electron renderer**, hitting a shared JSON readback endpoint | User wants the dashboard visible in-app (not bare-bones). The **JSON endpoint** is the reusable contract; the remote-caregiver browser frontend (M4/M5) is built against the same endpoint. Write the renderer view as framework-light `fetch`+DOM so logic can be lifted into the web view later. |
| 9 | Daily rollup | **Pool valid within-session measurements → daily median/IQR; sum counts; recompute rates on daily totals** | Volume-weighted and robust; matches "computed per session, rolled up per day" for distributional features. |
| 10 | Session definition | **5-min idle timeout** (settled §10); **manual force-close** for the demo | The 5-min line separates a measured in-session pause from ignored between-session absence ("absence ≠ decline"). Manual close avoids waiting idle on stage. |
| 11 | Ingest idempotency | **Upsert on `(user_id, date)`** | Repeated manual sends update today's row instead of duplicating, so the dashboard "today" point moves live. |
| 12 | Identity | **Fixed `user_id = usr_demo_001`** (per `docs/SCHEMAS.md`); **`device_id` generated once and persisted in `userData`** | M2 seeds history for the same user through the real path; the Electron app runs under that same id (§13). |

## 3. M1 data flow

```text
Electron main process (Node)
  uiohook-napi ──► capture module (keycodes/mouse deltas, in-memory, transient)
                     │  (SEAM: future text buffer + password exclusion attaches here)
                     ▼
                 session segmenter (5-min idle timeout; manual force-close)
                     ▼
                 per-session feature extractor (flight median/IQR, hold median/IQR,
                     typing speed, backspace rate, pause rate, mouse speed mean/var,
                     mouse pause count, movement count)
                     ▼
                 day-state store (JSON in userData, keyed by local date)
                     ▼
   ┌──────────── daily rollup (pool within-session measurements) ────────────┐
   │                                                                          │
   ▼ (IPC: live per-session stats)                    ▼ (flush: manual btn + timer)
 Electron renderer                          upload client ──HTTPS──► FastAPI
   • live per-session stats panel             Authorization: Bearer <secret>
   • in-app dashboard view ◄── GET readback ── POST /v1/ingest/daily-features
                                                          ▼
                                              validate (reject prohibited fields)
                                                          ▼
                                              upsert (user_id, date) → Postgres (JSONB)
```

**Privacy invariant enforced in code:** only the daily numeric vector crosses the
process/network boundary. Keycodes and mouse coordinates exist only transiently in
the main process to derive aggregates, then are discarded. No text, no raw
sequences, no coordinates are stored, logged, or uploaded (§10, `docs/DATA_GOVERNANCE.md`).

## 4. Task breakdown (ordered — riskiest integration first)

### Desktop (Electron / TypeScript)

- **T1 — `uiohook-napi` integration spike + capture module.** *(riskiest — do first)*
  - Add `uiohook-napi` dep; confirm it builds and streams keyboard + mouse events on Win11 x64 in the Electron **main** process (prebuilt binary; verify against Electron 43 ABI).
  - `desktop/src/features/capture.ts`: start/stop the hook, emit normalized `InputEvent`s (type, keycode/button, x/y, timestamp) on an internal emitter. Keycodes/coords used transiently only.
  - **Seam:** capture emits a typed event stream that a future text buffer can subscribe to; M1 subscribers use timing/identity only.
  - *De-risk gate:* if the native module misbehaves in packaged mode, resolve here before building anything downstream.

- **T2 — Session segmentation + per-session feature extraction.** `desktop/src/features/`
  - Session state machine: activity extends the open session; ≥5-min idle closes it; new activity opens a new one. Expose `forceCloseCurrentSession()` for the manual button.
  - Within-session pairing only: flight time (release→press of consecutive keys **in the same session**), hold time (press→release of same key). Coarse pauses (> threshold) counted per 100 keys.
  - Per-session aggregates: flight median/IQR, hold median/IQR, typing speed (keys/min), backspace rate/100, pause rate/100, mouse speed mean/variance (from coordinate deltas, coords discarded), mouse pause count, movement count.

- **T3 — Day-state store + daily rollup.** `desktop/src/sync/dayStore.ts`
  - Persist closed-session aggregates to `userData/day-state/<local-date>.json`.
  - Rollup (decision #9): pool valid within-session interval samples across the day → daily median/IQR; sum counts (keys, backspaces); recompute rates on daily totals; pool speeds.
  - Local calendar date defines "the day."

- **T4 — Upload client + flush action + live-stats IPC.** `desktop/src/sync/uploadClient.ts`, `desktop/src/preload/index.ts`, main IPC.
  - `flushNow()`: force-close current session → re-roll today's vector → `POST /v1/ingest/daily-features` with `Authorization: Bearer <INGESTION_AUTH_SECRET>`.
  - Periodic timer flush (low frequency).
  - IPC channel exposing live per-session stats (keystroke count, current flight-time median) to the renderer; extend the existing `cognitiveFingerprint` preload bridge.
  - Provision/persist `device_id` in `userData` on first run; `user_id = usr_demo_001`.

- **T5 — Renderer: live stats panel + in-app dashboard view.** `desktop/src/renderer/`
  - Live per-session stats panel (fed by IPC) — the "it's real" beat.
  - Dashboard view: framework-light `fetch` to the readback endpoint, renders today's + recent daily vectors. Manual "flush now" button wired to `flushNow()`.
  - Keep rendering logic decoupled from Electron APIs for future lift into the web caregiver view.

### API (FastAPI / Python)

- **T6 — Config + DB layer.** Add `sqlalchemy>=2` and a Postgres driver (`psycopg[binary]`) to `api/pyproject.toml`. Sync SQLAlchemy 2.0 for M1 simplicity (async is a later optimization).
  - `app/config.py`: pydantic-settings reading `APP_ENV`, `DATABASE_URL`, `INGESTION_AUTH_SECRET`, `LOG_LEVEL` (already in `docs/CONFIGURATION.md`).
  - `app/db/`: engine/session; `DailyFeatureVector` model — typed columns `user_id`, `device_id`, `date`, `schema_version`, `usable_day`, `source`, `created_at`; `feature_groups` as **JSONB**. Unique constraint on `(user_id, date)`. `metadata.create_all` on startup.

- **T7 — Ingest endpoint.** `app/routes/ingest.py` → `POST /v1/ingest/daily-features`
  - Bearer-secret auth dependency (reject missing/wrong with the documented error shape, no leakage).
  - Pydantic request model mirroring `docs/SCHEMAS.md#dailyfeaturevector`; **reject prohibited fields** (`text`, `raw_text`, `keys`, `key_sequence`, `mouse_coordinates`, `window_title`, `document_name`) via strict/`extra="forbid"` + explicit denylist test.
  - Upsert on `(user_id, date)`; return accepted status. (Detection is M3 — return a stub tier summary or omit tier; do **not** fabricate a tier.)

- **T8 — Readback endpoint.** `app/routes/read.py` → `GET /v1/users/{user_id}/daily-features/latest`
  - Returns recent stored daily vectors (raw numeric JSON) for the Electron dashboard view. Explicitly a lightweight readback, distinct from the M4 `GET /v1/users/{user_id}/dashboard` → `DashboardSummary` contract (which needs detection/tiers that don't exist yet).

## 5. Doc updates required by M1

- **`docs/API.md`** — add `GET /v1/users/{user_id}/daily-features/latest` (readback), document the ingest auth header (`Authorization: Bearer <INGESTION_AUTH_SECRET>`), and note ingest upsert-on-`(user_id,date)` semantics.
- **`docs/SCHEMAS.md`** — confirm the persisted `DailyFeatureVector` storage shape (JSONB `feature_groups` + typed columns); note the M1 subset of feature groups actually populated (`keystroke`, `mouse`, `usage`; **no** `linguistic` yet).
- **`docs/CONFIGURATION.md`** — mark `INGESTION_AUTH_SECRET` as enforced (was TBD); confirm `API_BASE_URL` is consumed by the desktop upload client.
- **`CLAUDE.md` / `desktop/CLAUDE.md` / `api/CLAUDE.md`** — update core runtime paths as files land.

## 6. Testing plan (respect the 80% coverage gate and existing markers)

**Desktop (vitest):**
- Session segmentation: activity extends; ≥5-min idle closes; force-close finalizes; new activity opens new session.
- Feature extraction: flight/hold pairing stays **within** a session (no cross-gap pairing); rollup pools correctly and sums counts.
- Upload payload shape: only aggregate numerics + identifiers; **no** prohibited fields; bearer header attached.

**API (pytest — markers `api`, `unit`, `privacy`, `security`):**
- `privacy`: ingest **rejects** each prohibited raw field.
- `api`: valid daily payload accepted and stored; readback returns it.
- `api`: upsert — same `(user_id, date)` updates, does not duplicate.
- `security`: missing/wrong bearer secret → documented error shape, no stack trace/leak.
- `unit`: config loads required env; rollup/validation helpers.

Run `bash ./scripts/check.sh --skip-install` for the cross-cutting gate before finishing.

## 7. Risks & mitigations

- **`uiohook-napi` native build/ABI vs Electron 43** — highest risk. Mitigation: T1 spike gates everything; verify in both `dev` and packaged/`build` modes early.
- **Global hooks + antivirus/permissions on Win11** — a global key hook can trip security tooling. Mitigation: test on the actual demo machine early; document any prompt.
- **Accidental sensitive capture** — mitigated structurally: M1 assembles no text, stores no coordinates; privacy tests assert prohibited fields are impossible to send. Do not add `console.log` of raw events (lint/review guard).
- **Clock/day-boundary edge** — a session spanning local midnight. M1: attribute a session to the date it **closes**; acceptable simplification, noted.

## 8. Explicitly OUT of scope for M1 (do not build)

- Any text buffering, linguistic features, semantic coherence, wedge features, embedder.
- Password/sensitive-field exclusion (comes with the text buffer).
- Detection: baselines, z-scores, Mahalanobis, CUSUM, tiers (M3).
- Synthetic data generator / evaluation harness (M2).
- Caregiver loop, consent screen, email, notifications (M5).
- Demo inject-drift / holiday-dip endpoints (M6).
- The real `DashboardSummary` contract and plain-language framings (M4).
- Alembic migrations / schema normalization (post-freeze cleanup).

## 9. Roadmap items logged during planning (don't lose these)

- **Post-schema-freeze DB cleanup:** move from JSONB + `create_all` to Alembic migrations and selectively normalized columns once the feature schema is final.
- **Text buffer bundle:** on-device text buffer + local embedder + **password/sensitive-field exclusion** ship together as one properly-scoped unit when linguistic/coherence features land. Capture seam from T1 is the attach point.
- **Async DB:** revisit sync→async SQLAlchemy if API concurrency matters.
- **Frontend lift:** M1 Electron dashboard rendering is written framework-light so its logic can move into the M4/M5 web caregiver view against the same JSON endpoint.
```
