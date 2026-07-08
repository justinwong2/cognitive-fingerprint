# Cognitive Fingerprint

Passive, privacy-first desktop app for early cognitive-change signals.

Cognitive Fingerprint learns a person's normal typing rhythm, mouse steadiness, writing clarity, and usage patterns, then flags sustained drift from that person's own baseline. It is explicitly non-diagnostic: it surfaces an early signal that may be worth a human conversation or a check-up, and it never produces a clinical score.

## How It Works

```text
Electron desktop app (Windows)
  keyboard/mouse capture -> on-device feature extraction -> local dashboard + upload buffer
      |
      | anonymous numeric feature vectors only (no raw keys, text, or coordinates)
      v
Nginx -> FastAPI service
  ingestion -> personal-baseline drift detection -> tiered alerts -> caregiver email
      |
      v
Postgres
```

1. The desktop app captures raw input locally, segments it into sessions, and computes aggregate numeric features. Raw events and text are discarded on-device and never uploaded.
2. Once a day, the app uploads an anonymous numeric feature vector to the API.
3. The detection engine compares each user against their own frozen baseline using whitened Mahalanobis-style scoring and CUSUM persistence, with common-mode rejection so travel, holidays, and low-usage weeks are not mistaken for decline.
4. Sustained multi-signal drift escalates through tiers: Tier 0 is a quiet self-view trend; Tier 2 sends one deduplicated email to an opted-in caregiver with a read-only magic-link dashboard.

Nothing here is a diagnosis. Detection is per-person drift, not population scoring.

## Quick Start (Local)

Prerequisites: Docker Desktop, Node 22.14+, and [uv](https://docs.astral.sh/uv/) (for seeding demo data). The desktop app is Windows-first.

### 1. Start the backend stack

From the repo root:

```powershell
Copy-Item .env.example .env
docker compose up -d --build
```

This starts Nginx (port 8000), the FastAPI service, Postgres, and Mailpit (a local email inbox at http://localhost:8025). Verify:

```powershell
Invoke-WebRequest -UseBasicParsing http://localhost:8000/health
```

Expected response includes `"status":"ok"`.

### 2. Start the desktop app

In a second terminal:

```powershell
cd desktop
Copy-Item .env.example .env
npm ci
npm run dev
```

The first screen is the consent setup; capture, upload, and status polling start only after consent is granted. After that, the dashboard shows live local stats and the personal-baseline trend.

The only pairing rule: `INGESTION_AUTH_SECRET` in `desktop/.env` must match the API's secret (both default to `local-dev-secret` locally), or uploads are rejected with `401`.

### 3. Seed demo history (recommended for judging)

A new install has no history, so seed a synthetic timeline through the real ingestion endpoint:

```powershell
cd api
uv sync --extra dev
$env:API_BASE_URL="http://localhost:8000"
$env:INGESTION_AUTH_SECRET="local-dev-secret"
uv run python -m app.synthetic seed-demo --scenario drift
```

Scenarios: `stable` (healthy baseline), `holiday-dip` (temporary dip that recovers without alarming anyone — the false-positive story), and `drift` (sustained multi-signal drift that escalates).

### 4. See the caregiver alert path

With the root `.env` defaults (`DEMO_MODE=true`, Mailpit), send a demo caregiver invite and Tier 2 alert:

```powershell
$body = @{ caregiver_email = "caregiver@example.test"; display_name = "Mum" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:8000/v1/demo/invite-caregiver" -ContentType "application/json" -Body $body
```

Open http://localhost:8025 to read the emails, and follow the magic link to the read-only caregiver dashboard. Demo endpoints exist only when demo flags are on and are kept out of production paths.

For hosted setup, resetting local data, backend verification, and the full manual-testing script, see `docs/LOCAL_DEVELOPMENT.md`.

### Optional: phone clone

An Expo React Native clone of the self-dashboard lives in `mobile/`. It uses aggregate touch rhythm inside the app instead of desktop typing rhythm and does not upload mobile vectors yet:

```bash
cd mobile
npm ci
npm run start
```

## Running Checks

```bash
bash ./scripts/check.sh              # full quality gate (lint, typecheck, tests for api + desktop)
bash ./scripts/check.sh --skip-install
```

## Project Layout

```text
desktop/            Electron app: capture, feature extraction, dashboard, upload buffer
mobile/             Expo React Native phone clone of the self-dashboard
api/                FastAPI service: ingestion, detection, alerts, caregiver views
api/app/detection/  Personal-baseline drift detector (whitened scoring, CUSUM, tiers)
api/app/synthetic/  Synthetic world generator, evaluation harness, demo seeding
docs/               Source-of-truth documentation
docker-compose.yml  Local stack: Nginx, API, Postgres, Mailpit
scripts/check.sh    Combined quality gate
tasks/              Working plans and notes (not canonical)
```

## Documentation

- `ARCHITECTURE.md` — system shape, data flow, and trust boundaries
- `docs/README.md` — documentation index
- `docs/API.md` — API contract
- `docs/DATA_GOVERNANCE.md` — privacy, consent, and data-boundary rules
- `docs/LOCAL_DEVELOPMENT.md` — detailed setup, verification, and manual testing
- `CLAUDE.md` / `AGENTS.md` — implementation guides for coding agents

## Core Invariants

- Early-signal wellness product, not a diagnostic or clinical classifier.
- Detection is per-person drift from baseline, not population scoring.
- Raw keystrokes, mouse coordinates, and text never leave the device.
- Only anonymous numeric feature vectors and alert events cross to the cloud.
- Absence of usage is missing data, not evidence of decline.
- Family alerts are opt-in, confidence-gated, and deduplicated per episode.

## License / Ownership

TBD.
