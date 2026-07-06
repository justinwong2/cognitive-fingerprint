# Desktop App

Planned Electron desktop app for Cognitive Fingerprint.

## Status

Package, quality tooling, and an Electron/Vite runtime shell are scaffolded. Product capture, dashboard UI, upload, and packaging code have not been added yet.

## Intended Responsibilities

- Capture keyboard and mouse activity locally.
- Compute aggregate behavioral features on-device.
- Discard raw events and text after feature extraction.
- Show local dashboard and per-session demo statistics.
- Buffer and upload anonymous numeric feature vectors to the API.

## Planned Structure

```text
desktop/
  README.md
  CLAUDE.md
  src/
    main/       Electron main process, capture, sessionization
    renderer/   Dashboard and demo UI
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
