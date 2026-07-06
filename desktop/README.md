# Desktop App

Planned Electron desktop app for Cognitive Fingerprint.

## Status

Package, quality tooling, Electron/Vite runtime shell, M1 movement tracking, daily vector upload/readback, and a renderer dashboard are scaffolded. The default renderer view is user-facing and shows plain-language behavior charts; the raw stored daily-vector readback remains available as a developer data view.

## Intended Responsibilities

- Capture keyboard and mouse activity locally.
- Compute aggregate behavioral features on-device.
- Discard raw events and text after feature extraction.
- Show local dashboard and per-session demo statistics.
- Buffer and upload anonymous numeric feature vectors to the API.

## Renderer Views

- **Overview:** user-facing dashboard using the sandbox-safe display name from the preload bridge. The main user-facing categories are `Typing rhythm`, `Mouse steadiness`, and `Routine shape`; the current supporting daily metrics shown are flight median and click rate.
- **Developer data:** raw aggregate readback view for the team, including live local stats, native capture health, a `Flush now` control, and the latest stored daily feature vector. This view is reachable from the top `View` switch and should remain aggregate-only.

## Dashboard Metric Semantics

The current Overview chart uses temporary 0-100 display scores derived from the
available aggregate fields. These are not clinical scores and are not compared
against other people.

- `Typing rhythm` is based on typing timing fields, primarily flight-time
  variability when a saved daily vector exists, with live flight median used as
  a fallback before saving.
- `Mouse steadiness` is based on saved mouse path efficiency when available,
  with live mouse movement activity shown separately.
- `Routine shape` is based on saved active minutes and session count.
- `Live activity shape` is a right-now visualization derived from current
  keystroke count, mouse movement count, and click pace.

Future user-facing trend charts should show these same aggregate domains across
days, weeks, and months once enough saved daily vectors exist. Until the API
returns longitudinal dashboard data, the app should avoid pretending to have
historical trend confidence.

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
