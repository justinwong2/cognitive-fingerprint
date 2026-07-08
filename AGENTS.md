# AGENTS.md

This file guides coding agents doing reviews or feature development in this repository.

> For implementation work: read `CLAUDE.md` first.

## Project Summary

Cognitive Fingerprint is a hackathon-stage, non-diagnostic early-signal product. The planned system is an Electron desktop app that computes behavioral features on-device, a React Native phone clone that explores aggregate finger/touch behavior locally, and a FastAPI service that stores anonymous aggregates, runs drift detection, and sends opt-in caregiver alerts.

## Deployment Context

The MVP target is a single-host deployment:

- Electron desktop app on the user's Windows machine
- FastAPI behind a reverse proxy
- Postgres for feature aggregates, baselines, caregiver mappings, alerts, and dedup state
- Transactional email for Tier 2 alerts

## Key Invariants

- Do not describe the product as diagnosing dementia or cognitive impairment.
- Compare each person only against their own baseline.
- Never send raw keystrokes, raw mouse/touch coordinates, raw touch paths, or text content to the API.
- Treat absence or low usage as missing data, not decline.
- Keep family alerts opt-in, confidence-gated, deduped, and non-alarming.
- Preserve the detection-to-alert-publishing boundary.

## Repo Map

```text
desktop/              Electron desktop app scaffold
mobile/               React Native phone clone scaffold
api/                  FastAPI service scaffold
docs/                 Canonical documentation
tasks/                Working plans and handovers
```

## Common Commands

Run all quality gates from the repo root:

```bash
bash ./scripts/check.sh
bash ./scripts/check.sh --skip-install
```

API:

```bash
cd api
uv sync --extra dev
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app
uv run pytest --cov=app --cov-report=term-missing
```

Desktop:

```bash
cd desktop
npm ci
npm run check
```

Mobile:

```bash
cd mobile
npm ci
npm run check
```

Pre-commit hooks:

```bash
uvx pre-commit install
uvx pre-commit run --all-files
```

## Data Handling Rules

- On-device only: raw events, text content, local NLP, optional embedding computation.
- Cloud allowed: anonymous numeric feature vectors, baseline statistics, alert events, caregiver mapping, operational metadata approved in `docs/DATA_GOVERNANCE.md`.
- Prohibited by default: raw text, key sequences, raw mouse/touch coordinates, raw touch paths, private window titles, secrets, and sensitive logs.

## Code Review Checklist

- Privacy boundary: no raw content or raw events leave the device.
- Schema/API compatibility: feature-vector and alert contracts match `docs/SCHEMAS.md` and `docs/API.md`.
- Detection behavior: sustained drift, persistence filtering, and multi-signal confirmation are preserved.
- Alert behavior: Tier 2 alerts are deduped, gated, and phrased as "worth a conversation/check-up", not diagnosis.
- Demo isolation: synthetic drift and demo shortcuts cannot leak into production mode.
- Configuration: new env vars are documented in `docs/CONFIGURATION.md`.
- Tests: changes include or update tests for the affected behavior.
- Documentation drift: update `docs/README.md` source-of-truth links when behavior changes.

## Feature Development Guidance

Prefer small vertical slices. Keep desktop capture, mobile touch capture, feature extraction, API ingestion, detection, notifications, and dashboard behavior behind clear boundaries. If a change crosses a privacy or trust boundary, update `docs/DATA_GOVERNANCE.md` in the same change.

## References

- `CLAUDE.md`
- `ARCHITECTURE.md`
- `docs/README.md`
- `docs/DATA_GOVERNANCE.md`
- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`
