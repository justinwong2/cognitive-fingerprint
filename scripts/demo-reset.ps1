# Demo reset: wipe ALL demo state so the app starts as a brand-new user with
# empty overview / weekly / monthly graphs.
#
# Run from the repo root BEFORE every demo startup:
#   pwsh ./scripts/demo-reset.ps1
#
# Clears two independent stores:
#   1. Local Postgres  -> the source of the History weekly/monthly graphs,
#      overview status, detection results, caregiver mappings, accounts.
#      (This is the part that actually empties the graphs.)
#   2. Electron local state (consent gate, day summaries, device identity)
#      -> so the first-run consent / sign-up screen shows again.
#
# After this, the graphs stay empty until you explicitly seed synthetic
# history:
#   cd api
#   $env:API_BASE_URL = "http://localhost:8000"
#   $env:INGESTION_AUTH_SECRET = "local-dev-secret"
#   uv run python -m app.synthetic seed-demo --scenario drift --user-id usr_demo_001 --device-id dev_demo_001
#
# The Docker stack (api, nginx, postgres, mailpit) must already be up.

$ErrorActionPreference = "Stop"

Write-Host "==> Truncating Postgres demo tables (empties overview/weekly/monthly graphs)..." -ForegroundColor Cyan
docker compose exec -T postgres psql -U cf_user -d cognitive_fingerprint -c "TRUNCATE TABLE daily_feature_vectors, daily_detection_results, alert_events, caregiver_mappings, app_users, auth_sessions, caregiver_access_tokens RESTART IDENTITY CASCADE;"
if ($LASTEXITCODE -ne 0) { throw "psql TRUNCATE failed. Is the Docker stack up? (docker compose up -d)" }

Write-Host "==> Clearing local desktop state (consent / day-state / identity)..." -ForegroundColor Cyan
$userData = Join-Path $env:APPDATA "cognitive-fingerprint-desktop"
foreach ($dir in @("consent","day-state","identity")) {
  Remove-Item -LiteralPath (Join-Path $userData $dir) -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "==> Done. New user + empty graphs. Run the seed command to load synthetic history." -ForegroundColor Green
