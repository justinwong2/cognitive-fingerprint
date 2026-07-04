# Desktop App

Planned Electron desktop app for Cognitive Fingerprint.

## Status

Scaffold only. Package files and source code have not been added yet.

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

No commands exist yet. When package scaffolding lands, add:

```bash
# install
# dev
# test
# lint
# typecheck
# package
```

## Privacy Boundary

Raw text, raw keystrokes, and raw mouse coordinates stay on this device. The upload layer may send only aggregate numeric feature vectors approved by `docs/SCHEMAS.md` and `docs/DATA_GOVERNANCE.md`.
