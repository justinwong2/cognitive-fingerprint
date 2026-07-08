# Cognitive Fingerprint by 404: Disease Not Found

**Passive, privacy-first early-signal monitoring for cognitive change.**

Cognitive Fingerprint is a desktop app that quietly learns a person's *own* normal
patterns — typing rhythm, mouse steadiness, writing clarity, and usage routine —
and flags a **sustained drift from that personal baseline**. It is explicitly
**non-diagnostic**: it surfaces an early signal that may be worth a human
conversation or a check-up, and can gently notify an opted-in caregiver.

Raw keystrokes, mouse coordinates, and typed text **never leave the device**.
Only anonymous numeric feature summaries are sent to the backend.

---

## Startup Guide

### Prerequisites

- **Docker Desktop** (backend stack: API, Postgres, Mailpit, Nginx)
- **Node.js 22.14.0+** (Electron desktop app)
- **[uv](https://docs.astral.sh/uv/)** (Python runner, used to seed synthetic data)

One-time setup — copy the local env templates:

```powershell
Copy-Item .env.example .env                 # repo root (backend stack)
Copy-Item desktop\.env.example desktop\.env # desktop app
```

The local defaults use `INGESTION_AUTH_SECRET=local-dev-secret` and
`API_BASE_URL=http://localhost:8000`.

### 1. Run the backend (Docker)

From the repo root:

```powershell
docker compose up -d --build
```

This starts the API, Postgres, Mailpit (local email inbox at
`http://localhost:8025`), and the Nginx proxy. Verify it's up:

```powershell
Invoke-WebRequest -UseBasicParsing http://localhost:8000/health   # -> {"status":"ok"}
```

### 2. Wipe all data (start fresh)

Run before every demo so the app opens as a brand-new user with **empty
overview / weekly / monthly graphs**:

```powershell
pwsh ./scripts/demo-reset.ps1
```

or

```
# 1. Wipe all backend data (local Postgres)
docker compose exec -T postgres psql -U cf_user -d cognitive_fingerprint -c "TRUNCATE TABLE daily_feature_vectors, daily_detection_results, alert_events, caregiver_mappings, app_users, auth_sessions, caregiver_access_tokens RESTART IDENTITY CASCADE;"

# 2. Wipe the desktop's local state so the consent/sign-up screen shows fresh
$userData = Join-Path $env:APPDATA "cognitive-fingerprint-desktop"
Remove-Item -LiteralPath (Join-Path $userData "consent")   -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $userData "day-state")  -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $userData "identity")   -Recurse -Force -ErrorAction SilentlyContinue
```

This truncates the local database **and** clears the desktop's local state
(consent, saved summaries, device id), so the first-run consent/sign-up screen
appears again.

### 3. Start the desktop app

```powershell
cd desktop
npm ci
npm run dev
```

On first launch you'll see the consent/sign-up screen. Capture and upload begin
only after consent is granted. Optionally invite a caregiver during sign-up —
their invite email lands in Mailpit (`http://localhost:8025`).

### 4. Generate synthetic history

The graphs stay empty until you explicitly seed a longitudinal history. This
loads 120 days of synthetic daily summaries through the real ingestion API:

```powershell
cd api
$env:API_BASE_URL = "http://localhost:8000"
$env:INGESTION_AUTH_SECRET = "local-dev-secret"
uv run python -m app.synthetic seed-demo --scenario drift --user-id usr_demo_001 --device-id dev_demo_001
```

Scenarios: `drift` (sustained decline → caregiver alert), `holiday-dip`
(temporary recovered dip → no alarm), `stable` (steady baseline). Reload the
dashboard to see the seeded trend.

---

## Architecture

```text
Electron desktop app
  capture -> on-device feature extraction -> upload buffer
      |  (anonymous numeric feature vectors + alert events only)
      v
FastAPI service (behind Nginx)
  ingestion -> personal-baseline drift detection -> caregiver alerts -> email
      |
      v
Postgres
```

## Tech Stack, Models & Data

| Area | What we used |
|------|--------------|
| Desktop | Electron + TypeScript (Vite); `uiohook-napi` for capture, `wink-nlp` for on-device linguistic stats |
| Backend | Python / FastAPI, SQLAlchemy, Postgres |
| Detection | **Unsupervised per-person statistics** — whitened z-scores + CUSUM drift accumulation with tiered, hysteresis-gated alerts. No trained ML model and no cross-person scoring. |
| Data | **Fully synthetic** longitudinal data from an in-repo multi-latent generator (`api/app/synthetic/`). No real user data or external dataset. |
| Email | Transactional email (Amazon SES in the hosted demo; Mailpit locally) |
| Infra | Docker Compose, Nginx reverse proxy |

## Core Invariants

- Early-signal wellness product — **not** a diagnostic or clinical classifier.
- Detection is **per-person drift from baseline**, never population scoring.
- Raw keystrokes, mouse coordinates, and text never leave the device.
- Only anonymous numeric features and alert events cross to the cloud.
- Absence of usage (travel, holiday, illness) is missing data, not decline.
- Caregiver alerts are opt-in, confidence-gated, and avoid alarming language.

## Team

<!-- Fill in before submission -->
- _LEE PEI XIN_
- _CHENG YI HSUEN_
- _JUSTIN WONG DAO YAN_
- _TIM HU_
- _HAO MING_

## Declarations

- **AI assistance:** AI coding assistants (Codex, Claude) were used to help write and
  review code during development.
- **Data:** all data shown in the demo is synthetically generated; no real
  personal or clinical data is used.
