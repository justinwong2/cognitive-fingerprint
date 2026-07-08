# Documentation Index

This index defines the current source-of-truth docs for Cognitive Fingerprint and marks working or historical material. If a behavior changes, update the relevant canonical doc in the same change.

## Current Operational Docs

1. Repository overview and quick start: `README.md`
2. Primary agent implementation guide: `CLAUDE.md`
3. Condensed agent guardrails and review checklist: `AGENTS.md`
4. Testing methodology and quality bar: `docs/TESTING.md`
5. Runtime configuration source of truth: `docs/CONFIGURATION.md`
6. AWS demo deployment runbook: `docs/deployment/aws-demo.md`

## Architecture And Contracts

1. Stable architecture reference: `ARCHITECTURE.md`
2. API contract reference: `docs/API.md`
3. Schema and persistence-shape reference: `docs/SCHEMAS.md`
4. Privacy, consent, retention, and data-boundary rules: `docs/DATA_GOVERNANCE.md`

## Product And Domain Docs

1. Original working design doc: `cognitive-fingerprint-design-doc.md`
2. Original hackathon architecture note: `cognitive-fingerprint-architecture-hackathon.md`
3. Reverse-engineered product requirements: `docs/PRD.md`
4. Reverse-engineered master implementation spec: `docs/MASTER_SPEC.md`
5. MVP implementation spec: `docs/specs/2026-07-04-hackathon-mvp-design.md`
6. Synthetic data and evaluation spec: `docs/specs/2026-07-05-synthetic-data.md`
7. Detection engine spec: `docs/specs/2026-07-06-detection-engine.md`

The original design docs are retained as high-context source material. When implementation behavior diverges, the canonical docs above should be updated first.

## Decisions

1. `docs/adr/2026-07-04-electron-fastapi-postgres-hackathon-stack.md`

## Subproject Docs

1. Desktop app guide: `desktop/CLAUDE.md`
2. Mobile app guide: `mobile/CLAUDE.md`
3. API service guide: `api/CLAUDE.md`

Add new subproject guides when a directory has its own package manager, runtime, deployment target, test suite, or sensitive boundary.

## Implementation Path Map

1. API runtime package: `api/app/`
2. Detection engine: `api/app/detection/`
   - Config loader and models: `api/app/detection/config.py`
   - Frozen baseline and scoring: `api/app/detection/baseline.py`, `api/app/detection/scoring.py`
   - CUSUM, tiers, recovery, episodes: `api/app/detection/cusum.py`, `api/app/detection/tiers.py`
   - Streaming detector assembly: `api/app/detection/detector.py`
   - File-based thresholds and direction table: `api/config/detection.yaml`
3. Synthetic world, evaluation harness, and demo seeding: `api/app/synthetic/`
   - Detector selection: `uv run python -m app.synthetic evaluate --detector drift|stub`
   - Sweep overrides: repeat `--set world...` or `--set detection...`
4. Desktop runtime package: `desktop/src/`
5. Mobile runtime package: `mobile/`

## Working Notes

Working plans, reviews, and handovers live in `tasks/`. They are not canonical unless promoted into `docs/` and linked from this index.

## Historical / Archived Docs

Archived docs live in `docs/archive/` and are retained for context only. Archived files must include a status banner explaining which current doc supersedes them.

## Drift Control

When behavior changes, update at minimum:

1. `docs/CONFIGURATION.md` for defaults, feature flags, and environment variables.
2. `docs/API.md` for endpoint, auth, rate-limit, or response-contract changes.
3. `docs/SCHEMAS.md` for public schema, persistence-shape, or event-payload changes.
4. `CLAUDE.md` and relevant subproject `CLAUDE.md` files for implementation guidance.
5. `docs/DATA_GOVERNANCE.md` for data classification, retention, logging, consent, or access-control changes.
6. `ARCHITECTURE.md` for changed boundaries, data flows, deployment shape, or persistence ownership.

## Drift Control By Change Type

### New API Endpoint

Update:

- `docs/API.md`
- `docs/SCHEMAS.md` if request or response models are new
- `CLAUDE.md` endpoint summary
- Relevant subproject guide, usually `desktop/CLAUDE.md`, `mobile/CLAUDE.md`, or `api/CLAUDE.md`
- `docs/DATA_GOVERNANCE.md` if data crosses a trust boundary
- Tests for auth, validation, error shape, and client behavior

### New Environment Variable

Update:

- `docs/CONFIGURATION.md`
- `.env.example` or deployment template when it exists
- `CLAUDE.md` if it affects local development or deployment
- Config tests

### Public Schema Change

Update:

- `docs/SCHEMAS.md`
- API contract tests
- Client type definitions or generated artifacts
- Migration notes if persistence changes
- `CLAUDE.md` invariants if schema rules are core behavior

### Sensitive Data Handling Change

Update:

- `docs/DATA_GOVERNANCE.md`
- `AGENTS.md` review checklist
- `CLAUDE.md` security section
- Redaction and error-handling tests
- `docs/TESTING.md` if the testing methodology or quality bar changes

### Deployment Change

Update:

- `docs/CONFIGURATION.md`
- `ARCHITECTURE.md`
- Deployment-specific README or compose files
- Smoke-check commands

### New Subproject

Add:

- `subproject/README.md`
- `subproject/CLAUDE.md`
- `subproject/docs/README.md` if it has multiple docs
- Root `CLAUDE.md` pointer
- `docs/README.md` index entry
- Separate commands and test instructions
