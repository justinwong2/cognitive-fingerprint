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

Current M1 capture paths:

- `src/features/capture.ts` owns the `uiohook-napi` adapter, normalized in-memory input stream, and live timing stats.
- `src/features/session.ts` owns 5-minute idle segmentation, manual session close, and per-session aggregate feature extraction.
- `src/main/liveStatsIpc.ts` starts capture in the Electron main process and publishes aggregate live stats to renderer windows.
- `src/sync/sessionRecorder.ts` subscribes to the capture stream and persists closed-session aggregate records.
- `src/sync/dayStore.ts` owns `userData/day-state/<local-date>.json`, daily rollup, and generated device-id persistence.
- `src/preload/index.ts` exposes the isolated live-stats subscription bridge and a sandbox-safe local display name.
- `src/renderer/app.ts` renders the user-facing overview by default and keeps raw aggregate readback behind the `Developer data` view.
- The live-stats bridge includes a capture health flag so the renderer can show when native input tracking is starting, active, or unavailable.

User-facing dashboard guidance:

- Prefer showing aggregate fields exactly as returned by the API or local live-stats bridge until the product defines a supported scoring method.
- Do not invent 0-100 marks or derived display scores without a documented basis.
- Use the sidebar layout to separate stored aggregate, current session, history, and developer inspection surfaces.
- Keep the Detection rules view aligned with `api/config/detection.yaml` and
  `api/app/notifications/alerting.py` whenever benchmark, tier, or alert-gate
  behavior changes.
- Warning/danger colors in stored aggregate views must come from the API's
  detection status/CUSUM response, not from raw metric value guesses.
- Technical field names are acceptable in the raw aggregate viewer because it is currently serving product exploration.
- The current history view uses local sample daily vectors for context and must render raw aggregate field graphs/tables, not derived trend scores.
- The dashboard preview of history must stay internally scrollable and visually smaller than the dedicated History page.
- Real history over days, weeks, or months should replace the sample history only when the app has longitudinal saved daily vectors or an API dashboard response to back it.

## Data Flow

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
