# API Service

Planned FastAPI service for Cognitive Fingerprint.

## Status

Package and quality tooling are scaffolded. A FastAPI app factory and `/health` endpoint are available. Product ingestion routes, persistence, detection, and notification code have not been added yet.

## Intended Responsibilities

- Accept anonymous daily feature vectors from the desktop app.
- Store aggregates, baselines, alert history, consent state, and dedup state in Postgres.
- Run unsupervised per-person drift detection.
- Serve dashboard summaries.
- Send opt-in caregiver alerts for high-confidence Tier 2 events.

## Planned Structure

```text
api/
  README.md
  CLAUDE.md
  app/
    routes/          FastAPI route modules
    detection/       Mahalanobis, CUSUM, tiers, recovery logic
    db/              Models, migrations, repositories
    notifications/   Alert publisher and email adapter
  tests/
```

## Commands

Install dependencies:

```bash
uv sync --extra dev
```

Run the local API server:

```bash
uv run uvicorn app.main:app --reload
```

Run quality gates:

```bash
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app
uv run pytest --cov=app --cov-report=term-missing
```

The FastAPI dev server and migration commands should be added when `app/main.py` and database migrations land.

## Privacy Boundary

The API must reject raw text, raw key sequences, and raw mouse coordinate streams. It stores only aggregate numeric vectors and approved operational/caregiver data.
