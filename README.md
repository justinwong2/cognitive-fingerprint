# Cognitive Fingerprint

Passive behavioral monitoring for early cognitive-change signals.

Cognitive Fingerprint is a hackathon-stage product concept for a privacy-first desktop app that learns a person's normal typing, mouse, writing, and usage patterns, then flags sustained drift from that person's own baseline. It is explicitly non-diagnostic: the product surfaces an early signal that may be worth a human conversation or check-up.

## Status

This repository is currently being bootstrapped from the design documents:

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`

Quality tooling, the API notification path, aggregate ingestion, personal-baseline drift detection, dashboard summaries, and the local reverse-proxy stack have landed. The intended MVP is an Electron desktop app plus a Python/FastAPI API, with synthetic longitudinal data for the demo and a real local capture prototype.

## Quick Start

Prerequisite: the desktop app requires Node 22.14.0 or newer. If you use `nvm`, run `nvm use 22.14.0` before installing desktop dependencies.

For the normal local demo flow, run the backend stack in Docker and the Electron
desktop app on your Windows host:

```powershell
docker compose up --build
```

```powershell
cd desktop
npm ci
npm run dev
```

The backend stack reads the root `.env`; the desktop dev process reads
`desktop/.env`. The local defaults use `local-dev-secret` for ingestion auth.

If you are actively developing the API with hot reload instead of running the API
container, start only Postgres in Docker and run Uvicorn locally:

```powershell
docker compose up -d postgres
cd api
$env:DATABASE_URL="postgresql+psycopg://cf_user:cf_password@localhost:5432/cognitive_fingerprint"
$env:INGESTION_AUTH_SECRET="local-dev-secret"
uv run uvicorn app.main:app --reload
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

From the repo root, run the combined local quality gate:

```bash
bash ./scripts/check.sh
```

Run the single-host local stack through Nginx:

```bash
docker compose up --build
```

The API is exposed at `http://localhost:8080`; Mailpit is available at `http://localhost:8025`.

Install the Git pre-commit hooks:

```bash
uvx pre-commit install
uvx pre-commit run --all-files
```

For repeat local checks after dependencies are installed:

```bash
bash ./scripts/check.sh --skip-install
```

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
  nginx.conf                        Local reverse-proxy configuration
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
