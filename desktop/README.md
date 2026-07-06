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
  display name from the preload bridge. It shows latest stored aggregate metadata,
  quality, every returned feature-group field, current-session aggregate stats,
  and raw local history.
- **Developer data:** raw aggregate readback view for the team, including live
  local stats, native capture health, a `Flush now` control, and the latest
  stored daily feature vector. This view is reachable from the sidebar and
  remains aggregate-only.
- **Detection rules:** read-only view of the current detection configuration
  values from `api/config/detection.yaml`, plus the Tier 2 alert gate from
  `api/app/notifications/alerting.py`. It shows baseline, CUSUM, tier,
  recovery, feature-group, and metric-direction settings without adding
  unsupported scores.

## Dashboard Metric Semantics

The renderer should not invent unsupported 0-100 marks. It displays aggregate
fields returned by the API as raw field names and values, plus current-session
aggregate stats from the Electron main process.

The history view uses local sample daily vectors for context. It renders raw
time-series graphs and a raw table for the same aggregate fields as the latest
stored aggregate. The dashboard preview keeps this area internally scrollable so
other page sections do not stretch around it. Future history should replace the
sample vectors with real aggregate daily vectors once enough saved data exists.

The detection-rules view mirrors the API's current drift configuration so the
team can inspect the thresholds that lead to Tier 1/Tier 2 states. These values
are non-diagnostic engineering thresholds and should stay aligned with
`api/config/detection.yaml` when detection tuning changes.

Stored aggregate values can show warning/danger text colors only when the API
returns a `ready` detection status from `/v1/users/{user_id}/detection/latest`.
The colors are based on real per-feature CUSUM proximity to the configured
feature threshold, not direct raw-value cutoffs. Until enough usable stored days
exist for the personal baseline, the dashboard reports baseline collection and
leaves raw values uncolored.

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
