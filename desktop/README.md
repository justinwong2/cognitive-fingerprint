# Desktop App

Planned Electron desktop app for Cognitive Fingerprint.

## Status

Package, quality tooling, and an Electron/Vite runtime shell are scaffolded. A static synthetic dashboard prototype is available in the renderer to show the intended user/caregiver view. Product capture, upload, persistence, and packaging code have not been added yet.

## Intended Responsibilities

- Capture keyboard and mouse activity locally.
- Compute aggregate behavioral features on-device.
- Discard raw events and text after feature extraction.
- Show local dashboard and per-session demo statistics.
- Buffer and upload anonymous numeric feature vectors to the API.

## Dashboard Prototype

The current renderer uses typed synthetic data to prototype the M4 dashboard shape:

- Overall steadiness trend chart over recent weeks.
- Plain-language feature group summaries: typing rhythm, writing clarity, mouse steadiness, and routine shape.
- Current tier copy phrased as a non-diagnostic "worth a gentle check-in" state.
- Local session summary showing aggregate-only status.
- Caregiver access panel reflecting the same-view visibility model.

This prototype does not connect to the API yet and does not implement raw capture. It is intended to guide design review before the ingestion, detection, and dashboard endpoints are wired in.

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
