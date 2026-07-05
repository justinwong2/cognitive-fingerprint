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

Run the synthetic evaluation harness:

```bash
uv run python -m app.synthetic evaluate --profile tune
uv run python -m app.synthetic evaluate --profile report
```

Seed one demo history through the real ingestion route:

```bash
uv run python -m app.synthetic seed-demo --scenario stable
uv run python -m app.synthetic seed-demo --scenario holiday-dip
uv run python -m app.synthetic seed-demo --scenario drift
```

Add migration commands when database migrations land.

## Current Structure

```text
app/routes/          API endpoints
app/detection/       Baselines, Mahalanobis scoring, CUSUM, tiers
app/db/              Persistence models and repositories
app/notifications/   Alert publisher, dedup, email provider adapter
app/synthetic/       Synthetic world generator, evaluation harness, demo seeding
app/main.py          FastAPI app factory and `/health` endpoint
tests/               API and detection tests
```

## Data Flow

1. Validate incoming daily aggregate feature vector.
2. Reject prohibited raw-content fields.
3. Store valid aggregate payload.
4. Update or compare against personal baseline.
5. Compute detection result and tier state.
6. Record alert event when thresholds are met.
7. Publish Tier 2 caregiver alert through the alert publisher.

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
- `EMAIL_API_KEY`
- `DEMO_MODE`
- `FEATURE_DEMO_DRIFT`
- `LOG_LEVEL`

The `seed-demo` synthetic CLI also reads `INGESTION_AUTH_SECRET` and, unless
`--api-base-url` is passed, `API_BASE_URL` to post through the real ingestion
endpoint.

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
- Synthetic generator and harness invariants from `../docs/specs/2026-07-05-synthetic-data.md`.
- Alert dedup prevents repeated emails for the same episode.
- Demo endpoints are disabled when flags are off.

## Related Files

- `../CLAUDE.md`
- `../ARCHITECTURE.md`
- `../docs/DATA_GOVERNANCE.md`
- `../docs/API.md`
- `../docs/SCHEMAS.md`
- `../docs/specs/2026-07-04-hackathon-mvp-design.md`
- `../docs/specs/2026-07-05-synthetic-data.md`
