# Slices — Milestone 1: Walking Skeleton

Status: Draft for review
Date: 2026-07-05
Source plan: `tasks/plan-milestone1.md`
Note: Vertical tracer-bullet slices. Not published as GitHub issues (per instruction).

## Overview

| # | Title | Type | Blocked by |
|---|-------|------|------------|
| 1 | Canned-vector pipeline: ingest → Postgres → in-app readback | AFK | None |
| 2 | `uiohook-napi` native integration + live stats panel | HITL | None |
| 3 | Session segmentation + per-session feature extraction | AFK | 2 |
| 4 | Day-state store, daily rollup, real captured vector end-to-end | AFK | 1, 3 |
| 5 | Manual flush control: force-close session, live upsert, timer | AFK | 4 |

Slices 1 and 2 are independent and can run in parallel — they isolate the two
riskiest unknowns (the end-to-end pipeline and the native global hook) so a
failure in one does not block progress on the other.

---

## Slice 1 — Canned-vector pipeline: ingest → Postgres → in-app readback

**Type:** AFK · **Blocked by:** None

### What to build

The complete non-capture pipeline, proven with a hardcoded daily feature vector.
The desktop app (or a dev trigger) POSTs a canned, schema-valid daily vector to
`POST /v1/ingest/daily-features` with a bearer secret; the API authenticates,
validates (rejecting prohibited raw fields), and upserts it into Postgres with
`feature_groups` stored as JSONB; the Electron renderer's in-app dashboard view
fetches `GET /v1/users/{user_id}/daily-features/latest` and displays the stored
numbers. No real input capture yet — this slice exists to de-risk the whole
pipeline independently of the native hook.

Uses fixed `user_id = usr_demo_001` and a constant placeholder `device_id`
(real device-id provisioning lands in Slice 4). Tables created via
`metadata.create_all` on startup; sync SQLAlchemy 2.0 + `psycopg[binary]`.

### Acceptance criteria

- [x] `POST /v1/ingest/daily-features` accepts a valid vector and stores it (JSONB `feature_groups` + typed columns).
- [x] Ingest **rejects** each prohibited field (`text`, `raw_text`, `keys`, `key_sequence`, `mouse_coordinates`, `window_title`, `document_name`).
- [x] Missing/invalid bearer secret returns the documented error shape with no stack trace or leaked detail.
- [x] Re-sending the same `(user_id, date)` updates the row instead of duplicating (upsert).
- [x] `GET /v1/users/{user_id}/daily-features/latest` returns stored vectors as JSON.
- [x] The Electron in-app dashboard view renders the returned numbers (framework-light `fetch` + DOM).
- [x] `docs/API.md`, `docs/SCHEMAS.md`, `docs/CONFIGURATION.md` updated (new readback endpoint, enforced auth header, upsert semantics, persisted storage shape).
- [x] Tests: `api`/`privacy`/`security` markers cover accept, prohibited-field rejection, auth failure, upsert; coverage gate (80%) holds.

### Blocked by

None — can start immediately.

---

## Slice 2 — `uiohook-napi` native integration + live stats panel

**Type:** HITL · **Blocked by:** None

### What to build

The riskiest integration, isolated. Add `uiohook-napi`, confirm it builds and
streams keyboard + mouse events with timestamps in the Electron **main** process
on Win11 x64 against Electron 43 — verified in **both** `dev` and packaged
(`build`) modes on the real demo machine. The capture module normalizes events
into an internal stream (type, keycode/button, x/y, timestamp) used transiently
in-memory only. The main process computes running live stats (keystroke count,
current flight-time median) and pushes them over IPC to a renderer live-stats
panel that updates as you type.

**Seam requirement:** the capture module emits a typed event stream that a future
text buffer can subscribe to; M1 subscribers consume timing/identity only — no
text is ever assembled, no coordinates or keycodes are persisted or logged.

HITL because it is an integration/risk gate: native-module ABI compatibility,
packaged-mode behavior, and Win11 antivirus/permission prompts need human
verification on the actual machine before downstream work builds on it.

### Acceptance criteria

- [ ] `uiohook-napi` builds and streams keyboard + mouse events in `dev` mode on Win11 x64 / Electron 43.
- [ ] Same verified in packaged/`build` mode; any AV or permission prompt documented.
- [x] Live-stats panel in the renderer shows keystroke count and current flight-time median updating live via IPC.
- [x] Capture layer exposes a typed event-stream seam (documented) for a future text-buffer subscriber; no text assembled.
- [x] No raw keycodes, coordinates, or event payloads are logged (review/lint guard).

Implementation note: `uiohook-napi@1.5.5` is installed and wired through
`desktop/src/features/capture.ts`, `desktop/src/main/liveStatsIpc.ts`,
`desktop/src/preload/index.ts`, and the renderer live-stats panel. Remaining
open items require HITL verification by running the app on the Win11 x64 demo
machine in dev and built modes and typing/moving the mouse.

### Blocked by

None — parallel to Slice 1.

---

## Slice 3 — Session segmentation + per-session feature extraction

**Type:** AFK · **Blocked by:** Slice 2

### What to build

Turn the raw capture stream into bounded sessions and per-session aggregates.
Session state machine: activity extends the open session; ≥5-min idle closes it;
new activity opens a new one; expose `forceCloseCurrentSession()`. Keystroke
pairing happens **strictly within** a session (flight time = release→press of
consecutive keys in the same session; hold time = press→release of the same key)
— never across an idle gap, which is how "absence ≠ decline" is enforced.
Compute per-session aggregates: flight median/IQR, hold median/IQR, typing speed,
backspace rate/100, pause rate/100, mouse speed mean/variance (from coordinate
deltas, coords then discarded), mouse pause count, movement count.

Verifiable via unit tests and the live-stats panel reflecting session boundaries.

### Acceptance criteria

- [x] Activity extends the current session; ≥5-min idle closes it; subsequent activity opens a new session.
- [x] `forceCloseCurrentSession()` finalizes the open session on demand.
- [x] Flight/hold pairing never spans a session boundary (test asserts no cross-gap pairing).
- [x] All listed per-session aggregates computed and exposed as a typed per-session record.
- [x] Mouse coordinates used only to derive speed/counts, then discarded (not stored).
- [x] Vitest covers segmentation transitions, within-session pairing, and aggregate math.

Implementation note: session segmentation and aggregate extraction live in
`desktop/src/features/session.ts`. `LiveInputStatsTracker` now reports the open
session's aggregate key count and flight median, so the renderer live-stats panel
resets at the 5-minute idle boundary. Closed session records expose aggregate
metrics only and do not include raw keycodes, buttons, or coordinates.

### Blocked by

- Slice 2 (needs the normalized capture stream).

---

## Slice 4 — Day-state store, daily rollup, real captured vector end-to-end

**Type:** AFK · **Blocked by:** Slice 1, Slice 3

### What to build

Wire real captured features through to Postgres, hitting M1's "done when."
Persist closed-session aggregates to a JSON file in Electron `userData`, keyed by
local date (survives mid-day restart). Roll up per decision #9: pool valid
within-session measurement samples across the day → daily median/IQR; sum counts
(keys, backspaces); recompute rates on daily totals; pool speeds. Feed the real
rolled-up daily vector into the upload client (replacing Slice 1's canned
payload) → API → DB → the in-app dashboard shows real captured numbers.
Provision and persist a generated `device_id` in `userData` on first run;
`user_id = usr_demo_001`.

Only the `keystroke`, `mouse`, and `usage` feature groups are populated (no
`linguistic` in M1).

### Acceptance criteria

- [x] Closed sessions persist to `userData/day-state/<local-date>.json` and reload after an app restart.
- [x] Daily rollup pools within-session samples into daily median/IQR; counts summed; rates recomputed on daily totals.
- [x] The real rolled-up vector uploads via the Slice-1 pipeline and appears in Postgres.
- [x] The in-app dashboard displays the real captured daily numbers.
- [x] A generated `device_id` is created once and persisted in `userData`; reused across runs.
- [x] Session spanning local midnight is attributed to its close date (documented simplification).
- [x] Vitest covers rollup pooling/summing and day-state persistence round-trip.

Implementation note: closed-session records are persisted by
`desktop/src/sync/sessionRecorder.ts` + `desktop/src/sync/dayStore.ts` as local
numeric rollup inputs only. The upload IPC now builds today's vector from the
day-state store, posts it through the existing Slice-1 ingest client, and the
renderer's primary action uploads today's captured aggregate instead of the old
canned vector.

### Blocked by

- Slice 1 (upload → API → DB → readback pipeline).
- Slice 3 (per-session features to roll up).

---

## Slice 5 — Manual flush control: force-close session, live upsert, timer

**Type:** AFK · **Blocked by:** Slice 4

### What to build

The demo controls that make the pipeline move on command. A "flush now" button in
the renderer calls `flushNow()`, which force-closes the current open session,
re-rolls today's daily vector including it, and upserts today's row via the
ingest endpoint — so pressing it repeatedly during a demo updates today's numbers
live without waiting out a 5-minute idle. Add a low-frequency periodic timer that
flushes automatically so the app also behaves like a real client.

### Acceptance criteria

- [x] "Flush now" button force-closes the current session, re-rolls today's vector, and POSTs it.
- [x] Repeated presses update the same `(user_id, date)` row and the dashboard "today" point moves live.
- [x] A low-frequency periodic timer flushes automatically.
- [x] Upload payload contains only aggregate numerics + identifiers and the bearer header (no prohibited fields) — asserted by test.
- [x] Vitest covers the force-close → re-roll → upload path and payload shape.

Implementation note: `desktop/src/sync/sessionRecorder.ts` exposes an awaited
manual force-close path, `desktop/src/main/dailyFeatureIpc.ts` owns `flushNow()`
and the low-frequency periodic flush timer, and the renderer's primary action now
calls `dailyFeatures.flushNow()` before refreshing latest readback.

### Blocked by

- Slice 4 (real daily vector + upload path).

---

## Deferred (not in these slices — see plan §8)

Text buffering, linguistic/coherence features, password-field exclusion,
detection (baselines/Mahalanobis/CUSUM/tiers), synthetic generator + harness,
caregiver loop/consent/email, demo inject endpoints, the real `DashboardSummary`
contract, and Alembic migration cleanup are out of M1 scope.
