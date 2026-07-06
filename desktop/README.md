# Desktop App

Planned Electron desktop app for Cognitive Fingerprint.

## Status

Package, quality tooling, Electron/Vite runtime shell, M1 movement tracking,
daily vector upload/readback, and a renderer dashboard are scaffolded. The
renderer now prioritizes raw aggregate stored fields rather than unsupported
derived marks.

## Intended Responsibilities

- Capture keyboard and mouse activity locally.
- Compute aggregate behavioral features on-device.
- Discard raw events and text after feature extraction.
- Show local dashboard and per-session preview statistics.
- Buffer and upload anonymous numeric feature vectors to the API.

## Renderer Views

- **Dashboard:** sidebar-driven raw aggregate viewer using the sandbox-safe
  display name from the preload bridge. It shows latest stored vector metadata,
  quality, every returned feature-group field, current-session aggregate stats,
  and raw local history.
- **Developer data:** raw aggregate readback view for the team, including live
  local stats, native capture health, a `Flush now` control, and the latest
  stored daily feature vector. This view is reachable from the sidebar and
  remains aggregate-only.

## Dashboard Metric Semantics

The renderer should not invent unsupported 0-100 marks. It displays aggregate
fields returned by the API as raw field names and values, plus current-session
aggregate stats from the Electron main process.

The history view uses local sample daily vectors for context. It renders raw
time-series graphs and a raw table for the same aggregate fields as the latest
stored vector. The dashboard preview keeps this area internally scrollable so
other page sections do not stretch around it. Future history should replace the
sample vectors with real aggregate daily vectors once enough saved data exists.

## Planned Structure

```text
desktop/
  README.md
  CLAUDE.md
  src/
    main/       Electron main process, capture, sessionization
    renderer/   Dashboard and local preview UI
    features/   Feature extraction and local NLP
    sync/       Upload buffer and API client
  tests/
```

## Commands

Requires Node 22.14.0 or newer for Electron development.

Install dependencies:

```bash
npm ci
```

Run the local desktop app:

```bash
npm run dev
```

Run quality gates:

```bash
npm run build
npm run lint
npm run format
npm run typecheck
npm run test
npm run check
```

`npm run preview` launches the built Electron/Vite output from `out/`.

## Privacy Boundary

Raw text, raw keystrokes, and raw mouse coordinates stay on this device. The upload layer may send only aggregate numeric feature vectors approved by `docs/SCHEMAS.md` and `docs/DATA_GOVERNANCE.md`.
