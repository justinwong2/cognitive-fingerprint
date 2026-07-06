# API Subproject Notes

This file guides coding agents working in the planned FastAPI service.

## Project Overview

The API service owns ingestion, persistence, drift detection, dashboard contracts, and caregiver alert delivery. It must preserve the cloud privacy boundary: no raw text or raw input events are accepted.

## Commands

Install dependencies:

```bash
uv sync --extra dev
```

Run quality gates:

```bash
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app
uv run pytest --cov=app --cov-report=term-missing
```

Run the local FastAPI dev server:

```bash
uv run uvicorn app.main:app --reload
```

Add migration commands when database migrations land.

## Current Structure

```text
app/routes/                        API endpoints (demo, ingestion, dashboard)
app/detection/                     Baselines, z-score group drift, sustained tier state
app/detection/pipeline.py          Shared detect+persist path (ingestion and demo drift)
app/db/                            Persistence models and repositories (Postgres)
app/notifications/                 Alert publisher, caregiver directory, email provider, renderer
app/notifications/alerting.py      Detection->Tier 2 alert trigger (episode dedup key)
app/notifications/caregivers.py    User->caregiver mapping + consent directory
app/notifications/templates/       Compiled email HTML (source: ../../emails/, MJML)
app/demo/                          Demo-only synthetic feature-vector generators
app/config.py                      pydantic-settings Settings (env var contract)
app/main.py                        FastAPI app factory, `/health`, router wiring
emails/                             Build-time-only Node workspace: MJML source -> compiled HTML
tests/                              API and detection tests
```

## Data Flow

1. Validate incoming daily aggregate feature vector.
2. Reject prohibited raw-content fields.
3. Store valid aggregate payload.
4. Update or compare against personal baseline.
5. Compute detection result and tier state.
6. Record detection result and tier state.
7. On a Tier 2 result, resolve the user's caregiver mapping; if it exists and consent is
   granted, schedule a Tier 2 alert through the alert publisher (in-process `BackgroundTasks`).
   The publisher's per-episode dedup key keeps one sustained episode to a single email.

## Invariants

- Do not accept endpoints for raw text, raw keys, or raw mouse coordinates.
- Detection compares users to their own baselines only.
- Alert publishing must stay behind a narrow interface so it can move from in-process to queue-backed delivery later.
- Demo drift endpoints are local/demo only and synthetic-data only.
- API responses use plain-language labels and avoid diagnostic claims.
- Caregiver email sends require opt-in consent state before production use.

## Runtime Configuration

Configuration owner: `docs/CONFIGURATION.md`.

Expected API variables:

- `APP_ENV`
- `DATABASE_URL`
- `INGESTION_AUTH_SECRET`
- `EMAIL_PROVIDER`
- `EMAIL_FROM`
- `EMAIL_AWS_REGION`
- `EMAIL_SMTP_HOST`
- `EMAIL_SMTP_PORT`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_SESSION_TOKEN`
- `DEMO_MODE`
- `FEATURE_DEMO_DRIFT`
- `LOG_LEVEL`

## API Contracts

Canonical contract docs:

- `../docs/API.md`
- `../docs/SCHEMAS.md`

Update both when routes or models change.

## Testing

Future API tests should cover:

- Ingestion accepts valid aggregate payloads.
- Ingestion rejects prohibited raw fields.
- Detection stays stable for baseline data.
- Temporary recovered dip does not escalate to Tier 2.
- Sustained multi-signal drift escalates to Tier 2.
- Alert dedup prevents repeated emails for the same episode.
- Demo endpoints are disabled when flags are off.

## Related Files

- `../CLAUDE.md`
- `../ARCHITECTURE.md`
- `../docs/DATA_GOVERNANCE.md`
- `../docs/API.md`
- `../docs/SCHEMAS.md`
- `../docs/specs/2026-07-04-hackathon-mvp-design.md`
