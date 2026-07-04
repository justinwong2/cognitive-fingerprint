# Desktop Subproject Notes

This file guides coding agents working in the planned Electron desktop app.

## Project Overview

The desktop app owns capture, on-device feature extraction, local demo/dashboard surfaces, and upload buffering. It is the privacy-critical side of the system because raw user activity exists only here.

## Commands

Install dependencies:

```bash
npm ci
```

Run quality gates:

```bash
npm run lint
npm run format
npm run typecheck
npm run test
npm run check
```

`npm run build` currently aliases TypeScript checking until Electron/Vite entry points land. Add dev and packaging commands when the Electron runtime is implemented.

## Current Structure

```text
src/main/       Electron main process, OS hooks, session detection
src/renderer/   UI, self-dashboard, demo controls
src/features/   Keystroke, linguistic, mouse, and usage feature extraction
src/sync/       Upload buffer, API client, retry behavior
tests/          Desktop tests
```

## Data Flow

1. Capture raw local input events.
2. Segment activity into sessions using the agreed idle timeout.
3. Compute per-session features.
4. Roll up features into a daily numeric vector.
5. Discard raw events and text content.
6. Upload only approved aggregate vectors to the API.

## Invariants

- Raw text and raw input events never leave the device.
- Password fields and sensitive contexts must be excluded from text processing.
- Foreground context should be coarse category only, not full private titles.
- Upload payloads must match `docs/SCHEMAS.md#dailyfeaturevector`.
- Demo controls must be disabled outside local/demo modes.
- UI labels should be plain-language, not raw technical statistics, except in explicitly local developer/demo views.

## Runtime Configuration

Configuration owner: `docs/CONFIGURATION.md`.

Expected desktop variables:

- `APP_ENV`
- `API_BASE_URL`
- `DEMO_MODE`
- `FEATURE_SEMANTIC_COHERENCE`
- `LOG_LEVEL`

## Testing

Future desktop tests should cover:

- Session boundary behavior.
- Feature extractors produce aggregate numeric outputs only.
- Upload client rejects prohibited raw-content fields.
- Demo controls are gated by configuration.
- Local logs do not include typed text or raw event streams.

## Related Files

- `../CLAUDE.md`
- `../docs/DATA_GOVERNANCE.md`
- `../docs/SCHEMAS.md`
- `../docs/API.md`
- `../docs/specs/2026-07-04-hackathon-mvp-design.md`
