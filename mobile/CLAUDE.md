# Mobile Subproject Notes

This file guides coding agents working in the React Native phone clone.

## Project Overview

The mobile app mirrors the desktop self-dashboard for phone use. It is an Expo React Native app that uses app-local touch interactions to compute aggregate finger and touch steadiness signals on-device. It is a mobile prototype, not a production mobile ingestion path.

## Commands

Install dependencies:

```bash
npm ci
```

Run locally:

```bash
npm run start
```

Run quality gates:

```bash
npm run typecheck
npm run test
npm run check
```

## Current Structure

```text
App.tsx                 React Native app shell and screens
src/features/           Finger/touch aggregate feature extraction
src/data/               Demo dashboard model and plain-language copy
src/types.ts            Mobile-only types
tests/                  Mobile unit tests
```

## Data Flow

0. Show the first-run consent screen; do not start touch tracking until the user grants consent.
1. Capture only touch interactions inside the mobile app.
2. Compute aggregate finger/touch features in memory.
3. Keep only numeric summaries in React state for the demo dashboard.
4. Discard raw touch positions immediately after each aggregate update.
5. Do not upload mobile feature vectors until the API schema explicitly supports a mobile `finger` group.

## Invariants

- Use `finger` / "Finger rhythm" for the mobile typing-adjacent signal. Do not label mobile behavior as desktop typing.
- Raw touch coordinates, raw touch paths, typed text, and private app context must not be stored, logged, displayed, emailed, or uploaded.
- The phone clone observes only in-app touches; it must not imply background/global phone capture.
- Mobile aggregate payloads are local-only unless `docs/SCHEMAS.md` and `docs/API.md` are updated for a mobile schema.
- Preserve the non-diagnostic stance: changes are "worth checking" or "worth a conversation", never a diagnosis.
- Treat low usage or absence as missing/incomplete context.

## Related Files

- `../CLAUDE.md`
- `../docs/DATA_GOVERNANCE.md`
- `../docs/SCHEMAS.md`
- `../docs/API.md`
- `../desktop/CLAUDE.md`
