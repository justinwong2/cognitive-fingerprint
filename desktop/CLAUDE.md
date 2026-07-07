# Desktop Subproject Notes

This file guides coding agents working in the planned Electron desktop app.

## Project Overview

The desktop app owns capture, on-device feature extraction, local preview/dashboard surfaces, and upload buffering. It is the privacy-critical side of the system because raw user activity exists only here.

## Commands

Install dependencies:

```bash
npm ci
```

Run quality gates:

```bash
npm run dev
npm run lint
npm run format
npm run typecheck
npm run test
npm run build
npm run check
```

`npm run dev` starts the Electron/Vite desktop app. `npm run build` produces the Electron/Vite output under `out/`, and `npm run preview` launches that built output.

## Current Structure

```text
src/main/       Electron main process, OS hooks, session detection
src/preload/    Isolated preload bridge for future desktop APIs
src/renderer/   UI, self-dashboard, local preview controls
src/features/   Keystroke, linguistic, mouse, and usage feature extraction
src/sync/       Upload buffer, API client, retry behavior
tests/          Desktop tests
```

Current capture paths (M1 timing, M6 linguistic):

- `src/features/capture.ts` owns the `uiohook-napi` adapter, normalized in-memory input stream, and live timing stats.
- `src/features/session.ts` owns 5-minute idle segmentation, manual session close, and per-session aggregate feature extraction.
- `src/features/keycodeText.ts` maps US-layout scancodes to characters and classifies editing/navigation keys for the text buffer.
- `src/features/textBuffer.ts` owns the in-memory per-field text segment buffer, cursor model, and self-correction episode counting; text is wiped at every flush.
- `src/features/linguisticMetrics.ts` owns the `wink-nlp` analyzer (tokenize, sentence-split, POS-tag) returning numeric sufficient statistics only.
- `src/features/linguistic.ts` owns linguistic segment lifecycle (flush on click, Enter, shortcuts, unmodelable navigation) and per-session pooling; `semantic_coherence_global` and password-field exclusion are deliberately not implemented (see `tasks/plan-milestone6.md` §3).
- `src/main/liveStatsIpc.ts` starts capture in the Electron main process and publishes aggregate live stats to renderer windows.
- `src/sync/sessionRecorder.ts` subscribes to the capture stream and persists closed-session aggregate records.
- `src/sync/dayStore.ts` owns `userData/day-state/<local-date>.json`, daily rollup, and generated device-id persistence.
- `src/preload/index.ts` exposes the isolated live-stats subscription bridge, the consent bridge, and a sandbox-safe local display name.
- `src/renderer/app.ts` shows the first-run consent screen until consent is granted, then renders the user-facing overview by default and keeps raw aggregate readback behind the `Developer data` view.
- `src/main/tier2Notifier.ts` builds the gentle, non-diagnostic Tier 2 self-check-in notification (with caregiver-sharing disclosure) and de-duplicates it per episode.
- `src/main/selfStatusPoll.ts` polls `GET /v1/users/{user_id}/self-status` and feeds each reading to the Tier 2 notifier via Electron `Notification`.
- `src/sync/consentStore.ts` persists the first-run consent-to-capture decision as local JSON in `userData/consent/` (never uploaded).
- `src/main/consentIpc.ts` owns the consent controller: the capture pipeline (input hook + upload + self-status poll) starts only after a persisted grant, at most once.
- `src/renderer/consent.ts` renders the first-run consent screen.
- The live-stats bridge includes a capture health flag so the renderer can show when native input tracking is starting, active, or unavailable.

User-facing dashboard guidance:

- Prefer showing aggregate fields exactly as returned by the API or local live-stats bridge until the product defines a supported scoring method.
- Do not invent 0-100 marks or derived display scores without a documented basis.
- Use the sidebar layout to keep Dashboard, History, Detection rules, and Developer data distinct. The Dashboard combines current-session aggregate stats with the latest stored aggregate readback.
- Keep the Detection rules view aligned with `api/config/detection.yaml` and
  `api/app/notifications/alerting.py` whenever benchmark, tier, or alert-gate
  behavior changes.
- Technical field names are acceptable in the raw aggregate viewer because it is currently serving product exploration.
- The History view renders the real `GET /v1/users/{user_id}/dashboard` model (M4): the
  overall-steadiness line from `composite_z` with Last month / Last year / All time range
  filters, gaps for unscored days, and a calibrating banner ("Learning your rhythm — day N
  of {baseline_usable_days}") for short histories. Below the large trend it may render raw
  per-feature mini graphs from `GET /v1/users/{user_id}/daily-features`; those graphs are
  client-side plots of approved numeric vectors only. The local sample `HISTORY_VECTORS`
  were deleted; do not reintroduce hardcoded history.
- The Dashboard view surfaces the model's `status` headline/detail, plain-language group
  cards (worth checking/no concern, including `usage`) and the caregiver-sharing disclosure
  when shared. While calibrating it shows the banner and hides all tier/drift language.
- Plot the steadiness line as "distance from your usual" with axis labels "Worth checking",
  "Usual range", and "No concern"; do not
  synthesize a 0-100 score.

## Data Flow

0. On first run, show the consent screen; do not start capture until the user grants consent (stored locally, never uploaded).
1. Capture raw local input events.
2. Segment activity into sessions using the agreed idle timeout.
3. Compute per-session features.
4. Persist closed-session numeric rollup inputs in `userData/day-state/`, keyed by local close date.
5. Roll up features into a daily numeric vector.
6. Discard raw events and text content.
7. Upload only approved aggregate vectors to the API.

## Invariants

- Raw text and raw input events never leave the device.
- Renderer live stats receive only aggregate counts/medians, never keycodes, buttons, coordinates, or raw event payloads.
- Password fields and sensitive contexts must be excluded from text processing.
- Foreground context should be coarse category only, not full private titles.
- Upload payloads must match `docs/SCHEMAS.md#dailyfeaturevector`.
- Local preview controls must be disabled outside configured preview modes.
- UI labels should be plain-language, not raw technical statistics, except in explicitly local developer/preview views.
- The default renderer view is for the monitored user. Developer/raw aggregate panels must stay behind a clearly labelled view switch.

## Runtime Configuration

Configuration owner: `docs/CONFIGURATION.md`.

Expected desktop variables:

- `APP_ENV`
- `API_BASE_URL`
- `INGESTION_AUTH_SECRET`
- `DEMO_MODE`
- `FEATURE_SEMANTIC_COHERENCE`
- `LOG_LEVEL`

## Testing

Future desktop tests should cover:

- Session boundary behavior.
- Feature extractors produce aggregate numeric outputs only.
- Upload client rejects prohibited raw-content fields.
- Local preview controls are gated by configuration.
- Local logs do not include typed text or raw event streams.

## Related Files

- `../CLAUDE.md`
- `../docs/DATA_GOVERNANCE.md`
- `../docs/SCHEMAS.md`
- `../docs/API.md`
- `../docs/specs/2026-07-04-hackathon-mvp-design.md`
