# API Service

Planned FastAPI service for Cognitive Fingerprint.

## Status

Scaffold only. Package files and source code have not been added yet.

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

No commands exist yet. When Python package scaffolding lands, add:

```bash
# install
# dev server
# test
# lint
# typecheck
# migrations
```

## Privacy Boundary

The API must reject raw text, raw key sequences, and raw mouse coordinate streams. It stores only aggregate numeric vectors and approved operational/caregiver data.
