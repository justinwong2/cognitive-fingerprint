# Cognitive Fingerprint

Passive behavioral monitoring for early cognitive-change signals.

Cognitive Fingerprint is a hackathon-stage product concept for a privacy-first desktop app that learns a person's normal typing, mouse, writing, and usage patterns, then flags sustained drift from that person's own baseline. It is explicitly non-diagnostic: the product surfaces an early signal that may be worth a human conversation or check-up.

## Status

This repository is currently being bootstrapped from the design documents:

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`

Quality tooling, the API notification path, aggregate ingestion, personal-baseline drift detection, dashboard summaries, and the hosted reverse-proxy stack have landed. The intended MVP is an Electron desktop app plus a Python/FastAPI API, with synthetic longitudinal data for the demo and a real local capture prototype.

## Quick Start

Prerequisite: the desktop app requires Node 22.14.0 or newer. If you use `nvm`, run `nvm use 22.14.0` before installing desktop dependencies.

The default demo flow is hosted: API + Nginx run on EC2, Postgres is Amazon RDS,
email is Amazon SES, and the Windows desktop app points at the public API URL.

On the EC2 host:

```powershell
Copy-Item .env.example .env
notepad .env
docker compose --env-file .env up -d --build
docker compose --env-file .env ps
```

On the Windows desktop machine:

```powershell
cd desktop
Copy-Item .env.example .env
notepad .env
npm ci
npm run dev
```

The EC2 stack reads the root `.env`; the desktop dev process reads
`desktop/.env`. `INGESTION_AUTH_SECRET` must be identical in both files.

## Environment Files

None of the `.env` files are committed (they are gitignored). Copy the tracked
`*.example` templates and fill them in on the machine that owns each runtime:

| File | Copy from | Who needs it |
|------|-----------|--------------|
| `.env` (repo root) | `.env.example` | EC2 host running Docker Compose |
| `desktop/.env` | `desktop/.env.example` or `desktop/env.aws.example` | Windows machine running Electron |
| `api/.env` | `api/.env.example` | Only if running FastAPI directly without Docker |

The one rule that trips people up: **`INGESTION_AUTH_SECRET` in `desktop/.env`
must match the secret on the EC2 API host.** If it does not, uploads are rejected
with `401`.

## Set Up Online Hosted API

Use this when the API should run online and the Windows desktop app should upload
to the hosted stack.

On the online host:

```powershell
cd C:\projects\codex_for_healthcare\src\cognitive-fingerprint
Copy-Item .env.example .env
notepad .env
```

Set at minimum:

```dotenv
APP_ENV=demo
DATABASE_URL=postgresql+psycopg://cf_app:<password>@<rds-endpoint>:5432/cognitive_fingerprint?sslmode=require
INGESTION_AUTH_SECRET=<same-long-secret-used-by-desktop>
API_BASE_URL=https://cognitive-fingerprint.work.gd
CAREGIVER_BASE_URL=https://cognitive-fingerprint.work.gd
EMAIL_PROVIDER=ses
EMAIL_FROM=alerts@cognitive-fingerprint.work.gd
EMAIL_AWS_REGION=ap-southeast-1
DEMO_MODE=true
FEATURE_DEMO_DRIFT=true
```

Start or rebuild the hosted stack:

```bash
docker compose --env-file .env up -d --build
docker compose --env-file .env ps
```

Verify it from the Windows machine:

```powershell
Invoke-WebRequest -UseBasicParsing https://cognitive-fingerprint.work.gd/health
```

Expected response includes `"status":"ok"`.

The API also supports account auth endpoints:

```powershell
$body = @{
  email = "user@example.com"
  password = "correct horse battery staple"
  display_name = "Mum"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "https://cognitive-fingerprint.work.gd/v1/auth/signup" `
  -ContentType "application/json" `
  -Body $body
```

Current desktop note: the backend signup/signin routes exist, but the Electron
app still starts with the first-run consent/setup screen rather than a dedicated
login/signup page.

## Set Up Local Windows Desktop

Use this on the Windows machine that runs Electron and captures local aggregate
features.

```powershell
cd C:\projects\codex_for_healthcare\src\cognitive-fingerprint\desktop
Copy-Item .env.example .env
notepad .env
npm ci
npm run dev
```

For the hosted demo path, set `desktop/.env` like:

```dotenv
APP_ENV=demo
API_BASE_URL=https://cognitive-fingerprint.work.gd
INGESTION_AUTH_SECRET=<same-long-secret-used-by-api>
DEMO_MODE=true
FEATURE_SEMANTIC_COHERENCE=false
LOG_LEVEL=info
```

For a local API instead, set `API_BASE_URL=http://127.0.0.1:8000` and run the API
locally:

```powershell
cd C:\projects\codex_for_healthcare\src\cognitive-fingerprint\api
Copy-Item .env.example .env
notepad .env
uv sync --extra dev
uv run uvicorn app.main:app --reload
```

On first launch, the desktop app should show the consent/setup screen. Capture,
upload, and self-status polling start only after consent is granted.

## Reset Local Data And Start New Tracking

Stop the desktop app first: close the Electron window/tray and stop
`npm run dev`.

Then remove the local Electron state:

```powershell
$userData = Join-Path $env:APPDATA "cognitive-fingerprint-desktop"

Remove-Item -LiteralPath (Join-Path $userData "consent") -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $userData "day-state") -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $userData "identity") -Recurse -Force -ErrorAction SilentlyContinue

Get-ChildItem -Force $userData
```

This resets:

- first-run consent/setup state
- local closed-session daily rollups
- generated local device id

Restart tracking:

```powershell
cd C:\projects\codex_for_healthcare\src\cognitive-fingerprint\desktop
npm run dev
```

The first-run setup screen should appear again and the app will create a fresh
device id after consent.

Cloud data is separate. If the desktop already uploaded rows to the hosted API,
deleting local `day-state` does not delete the hosted Postgres rows for that
`user_id`; those require a database cleanup or a future reset endpoint.

## Hosted Verification

Verify the public API from Windows:

```powershell
Invoke-WebRequest -UseBasicParsing https://cognitive-fingerprint.work.gd/health
```

Verify the API container is using RDS on EC2 without printing the password:

```bash
docker compose --env-file .env exec api python -c "from app.config import Settings; s=Settings(); print(s.app_env); print(s.database_url.split('@')[-1])"
```

Verify data table counts in RDS:

```bash
docker compose --env-file .env exec api python -c "from app.config import Settings; from app.db.session import create_database; from sqlalchemy import text; db=create_database(Settings().database_url); s=db.session_factory(); print(s.execute(text('select count(*) from daily_feature_vectors')).scalar()); print(s.execute(text('select count(*) from caregiver_mappings')).scalar()); print(s.execute(text('select count(*) from caregiver_access_tokens')).scalar()); print(s.execute(text('select count(*) from alert_events')).scalar())"
```

Seed synthetic demo history into the hosted API/RDS path:

```powershell
cd api
$env:API_BASE_URL="https://cognitive-fingerprint.work.gd"
$env:INGESTION_AUTH_SECRET="<same-secret-as-ec2-and-desktop>"
uv run python -m app.synthetic seed-demo
```

Install and verify each subproject independently:

```bash
cd api
uv sync --extra dev
uv run uvicorn app.main:app --reload
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app
uv run pytest --cov=app --cov-report=term-missing
```

```bash
cd desktop
npm ci
npm run dev
npm run check
```

From the repo root, run the combined quality gate:

```bash
bash ./scripts/check.sh
```

Install the Git pre-commit hooks:

```bash
uvx pre-commit install
uvx pre-commit run --all-files
```

For repeat checks after dependencies are installed:

```bash
bash ./scripts/check.sh --skip-install
```

## Manual Testing

Use this flow when validating the app end to end after UI, API, email, consent,
or notification changes. The runtime path should remain hosted:

```text
Windows Electron -> https://cognitive-fingerprint.work.gd -> EC2 API -> RDS/SES
```

### 1. Start or rebuild the EC2 stack

On EC2:

```bash
docker compose --env-file .env up -d --build
docker compose ps
```

Check the API through Nginx:

```bash
curl https://cognitive-fingerprint.work.gd/health
```

Expected result:

```json
{"status":"ok"}
```

If you changed files under `api/app/notifications/templates/` or rebuilt email
templates from `api/emails/src/`, rebuild the API container before testing. The
Docker image copies `api/app` at build time; it does not live-mount template
files.

```bash
docker compose --env-file .env up -d --build api
```

### 2. Start Electron

On Windows:

```powershell
cd desktop
npm ci
npm run dev
```

Manual checks:

- The first screen should show the Cognitive Fingerprint logo and the consent setup.
- Capture should not start until consent is granted.
- Fill the display name and age range.
- Optionally add caregiver name/email and check caregiver sharing consent.
- After granting consent, the dashboard should show the logo, live local stats, and daily feature controls.
- Use `Flush now` and `Refresh` to confirm the API/readback path still responds.

Keep the privacy boundary in mind while testing: the renderer may show aggregate
counts and medians, but it must not show raw key sequences, typed text, or raw
mouse coordinates.

### 3. Test SES emails

Make sure demo mode and SES are enabled in the EC2 `.env` before using the demo
email endpoints:

```dotenv
DEMO_MODE=true
FEATURE_DEMO_DRIFT=true
EMAIL_PROVIDER=ses
EMAIL_FROM=alerts@cognitive-fingerprint.work.gd
EMAIL_AWS_REGION=ap-southeast-1
CAREGIVER_BASE_URL=https://cognitive-fingerprint.work.gd
```

After changing `.env`, restart the API container:

```bash
docker compose --env-file .env up -d --build api
```

Send a caregiver magic-link invite:

```powershell
$body = @{
  caregiver_email = "caregiver@example.test"
  display_name = "Mum"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "https://cognitive-fingerprint.work.gd/v1/demo/invite-caregiver" `
  -ContentType "application/json" `
  -Body $body
```

Expected SES checks:

- Subject mentions the invite.
- Email has the newer "Private steadiness sharing" header.
- CTA says "Open the private dashboard".
- Copy says the view is read-only and not a diagnosis.

Send a Tier 2 caregiver alert:

```powershell
$dedup = "manual-test-$(Get-Date -Format yyyyMMddHHmmss)"
$body = @{
  caregiver_email = "caregiver@example.test"
  display_name = "Mum"
  duration_weeks = 6
  dedup_key = $dedup
  signal_labels = @("Typing rhythm", "Mouse steadiness", "Writing clarity")
  dashboard_url = "https://cognitive-fingerprint.work.gd/caregiver/demo"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "https://cognitive-fingerprint.work.gd/v1/demo/send-tier2-alert" `
  -ContentType "application/json" `
  -Body $body
```

Use a fresh `dedup_key` every time. The alert publisher intentionally skips
duplicate keys so one sustained episode does not send repeated caregiver emails.

Expected SES checks:

- Email has the newer "Personal-baseline update" treatment.
- The signal card says "Sustained change across ...".
- Signal chips are plain-language labels only.
- Copy says "not a diagnosis" and mentions stress, medication, or illness.
- CTA says "View the dashboard".

Send a weekly user digest:

```powershell
$body = @{
  user_email = "user@example.test"
  display_name = "Mum"
  tier = "tier_0"
  caregiver_display_name = "Alex"
  dashboard_url = "https://cognitive-fingerprint.work.gd/caregiver/demo"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "https://cognitive-fingerprint.work.gd/v1/demo/send-weekly-digest" `
  -ContentType "application/json" `
  -Body $body
```

Expected SES checks:

- Email says monitoring is on.
- It reminds the monitored person whether caregiver sharing is active.
- It links to the dashboard without including raw metrics in the email.

### 4. Rebuild MJML email templates

Edit only the MJML sources under `api/emails/src/`, then compile them into the
static templates used by the API runtime:

```powershell
cd api/emails
npm ci
npm run build
```

This updates:

- `api/app/notifications/templates/caregiver_invite.html`
- `api/app/notifications/templates/tier2_alert.html`
- `api/app/notifications/templates/weekly_digest.html`

Then rebuild the API container:

```bash
cd ../..
docker compose --env-file .env up -d --build api
```

Run focused notification checks:

```powershell
cd api
uv run pytest tests\test_notifications_invite.py tests\test_notifications_renderer.py tests\test_notifications_service.py
uv run ruff check app\notifications tests\test_notifications_invite.py tests\test_notifications_renderer.py tests\test_notifications_service.py
```

### 5. Backend smoke checks

Useful commands while manually testing:

```bash
docker compose logs -f api
docker compose ps
```

If a demo endpoint returns `404`, check that both `DEMO_MODE=true` and
`FEATURE_DEMO_DRIFT=true` are set for the API container. If an email still shows
the old design, send a new email and confirm the API container was rebuilt after
the template change.

## Project Layout

```text
.
  README.md                         Human quick start
  CLAUDE.md                         Primary agent implementation guide
  AGENTS.md                         Condensed agent rules and review checklist
  ARCHITECTURE.md                   Stable system architecture
  cognitive-fingerprint-*.md        Original design and hackathon architecture notes
  desktop/                          Planned Electron desktop app
  api/                              FastAPI service
  nginx.conf                        Hosted reverse-proxy configuration
  scripts/check.sh                  Local quality gate runner
  docs/                             Source-of-truth project documentation
  tasks/                            Working plans, handovers, and implementation notes
```

## Documentation Map

- `CLAUDE.md` is the first file for implementation agents to read.
- `AGENTS.md` is the condensed guardrail and review checklist.
- `ARCHITECTURE.md` describes the durable system shape and trust boundaries.
- `docs/README.md` indexes source-of-truth docs and drift-control rules.
- `docs/DATA_GOVERNANCE.md` owns privacy, consent, storage, logging, and data-boundary rules.
- `docs/CONFIGURATION.md` owns runtime configuration once code is added.

## Core Invariants

- This is an early-signal wellness product, not a diagnostic or clinical classifier.
- Detection is per-person drift from baseline, not population scoring.
- Raw keystrokes, mouse coordinates, and text do not leave the user's device.
- Only anonymous numeric feature vectors and alert events may cross to the cloud.
- Absence of usage is missing data, not evidence of decline.
- Family alerts are opt-in, confidence-gated, and should avoid alarming language.

## License / Ownership

TBD.
