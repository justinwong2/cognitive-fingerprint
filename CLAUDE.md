# CLAUDE.md

This file provides implementation guidance for coding agents working in this repository.

## Project Overview

Cognitive Fingerprint is a passive, privacy-first app family for early cognitive-change signals. The desktop app learns a user's personal baseline across typing rhythm, mouse steadiness, writing clarity, and light usage patterns; the phone clone explores app-local finger/touch rhythm. Detection remains unsupervised per-person sustained drift.

The product stance is important: this is not a diagnostic, not a supervised classifier, and not a cross-person cognitive score. It is a non-diagnostic early signal that can support a human conversation.

## Current Status

The repository is in bootstrap state. The source design docs are:

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`

Implementation folders contain package/tooling scaffolds plus the first API slices: notification publishing, aggregate ingestion, personal-baseline drift detection, dashboard summaries, and the local Nginx reverse proxy.

## Read Order For Implementation

1. `CLAUDE.md`
2. Relevant subproject guide, such as `desktop/CLAUDE.md`, `mobile/CLAUDE.md`, or `api/CLAUDE.md`
3. `docs/README.md`
4. Topic docs affected by the change, especially `docs/DATA_GOVERNANCE.md`, `docs/API.md`, and `docs/SCHEMAS.md`
5. Relevant spec, ADR, or task plan
6. Source code and tests

## Commands

Run the full local quality gate from the repo root:

```bash
bash ./scripts/check.sh
```

For repeat checks after dependencies are already installed:

```bash
bash ./scripts/check.sh --skip-install
```

API commands:

```bash
cd api
uv sync --extra dev
uv run uvicorn app.main:app --reload
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app
uv run pytest --cov=app --cov-report=term-missing
```

Desktop commands:

```bash
cd desktop
npm ci
npm run dev
npm run lint
npm run format
npm run typecheck
npm run test
npm run build
npm run check
```

Mobile commands:

```bash
cd mobile
npm ci
npm run start
npm run typecheck
npm run test
npm run check
```

Install and run root pre-commit hooks:

```bash
uvx pre-commit install
uvx pre-commit run --all-files
```

## Architecture

The hackathon architecture is a modular monolith on one cloud host plus an Electron desktop app.

```text
Electron desktop app
  capture hooks -> on-device feature extraction -> local dashboard/upload buffer
      |
      | anonymous numeric feature vectors and alert events only
      v
FastAPI service behind reverse proxy
  ingestion -> drift detection -> alert publishing -> email provider
      |
      v
Postgres
```

The intended MVP uses:

- Electron main process for Windows-first keyboard/mouse capture and local feature extraction.
- Electron renderer for the self-dashboard and demo views.
- Expo React Native for the phone clone, with local-only finger/touch aggregate exploration.
- Python/FastAPI for ingestion, detection, dashboard API, and caregiver notifications.
- Postgres for feature aggregates, baselines, caregiver mappings, alert history, and dedup state.
- Transactional email for Tier 2 caregiver alerts.

See `ARCHITECTURE.md` for the stable architecture reference.

## Current Directory Map

```text
desktop/              Planned Electron app
mobile/               React Native phone clone
api/                  Planned FastAPI app
api/emails/           Build-time-only Node workspace: MJML email source compiled to static HTML
docs/                 Canonical project docs
docs/adr/             Architecture decision records
docs/specs/           Feature design specs
docs/archive/         Historical, non-authoritative docs
tasks/                Plans, reviews, handovers, and working notes
```

## Core Runtime Paths

Core runtime paths:

- Desktop app entry point: `desktop/src/main/`
- Desktop renderer entry point: `desktop/src/renderer/`
- Desktop feature extraction: `desktop/src/features/`
- Desktop upload buffer: `desktop/src/sync/`
- Mobile app entry point: `mobile/App.tsx`
- Mobile finger/touch feature extraction: `mobile/src/features/`
- API entry point: `api/app/main.py`
- API routes: `api/app/routes/`
- Detection logic: `api/app/detection/`
- Persistence models/repositories: `api/app/db/`
- Notification publishing: `api/app/notifications/`

If implementation chooses different paths, update this file, the relevant subproject `CLAUDE.md`, and `docs/README.md`.

## API Endpoints

The canonical API reference is `docs/API.md`. Planned hackathon endpoints are:

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| `POST` | `/v1/auth/signup` | None | Create a monitored-person account and bearer session, implemented |
| `POST` | `/v1/auth/signin` | None | Sign in with email/password and return a bearer session, implemented |
| `POST` | `/v1/auth/login` | None | Alias for signin, implemented |
| `POST` | `/v1/auth/signout` | User bearer token | Revoke the presented bearer session, implemented |
| `GET` | `/v1/auth/me` | User bearer token | Return the current account profile, implemented |
| `POST` | `/v1/ingest/daily-features` | Bearer `INGESTION_AUTH_SECRET` | Accept daily anonymous feature vectors, implemented |
| `GET` | `/v1/users/{user_id}/daily-features/latest` | None in M1 | Return latest stored daily vector for in-app readback, implemented |
| `GET` | `/v1/users/{user_id}/self-status` | None in M1 | Return the user's own drift tier and caregiver-sharing disclosure for the desktop self-view / Tier 2 notification, implemented |
| `GET` | `/v1/users/{user_id}/dashboard` | None in M1 | Return the shared dashboard model (tier, plain-language status, group chips, overall-steadiness series) computed on demand by the shared v2 replay, implemented |
| `POST` | `/v1/caregivers/invite` | User bearer token | Mint and email a caregiver magic link for the authenticated user, implemented |
| `POST` | `/v1/caregivers/revoke` | User bearer token | Soft-revoke caregiver magic links for the authenticated user, implemented |
| `POST` | `/v1/demo/register-caregiver` | Demo-only | Register a user's caregiver mapping and consent for the demo, implemented |
| `POST` | `/v1/demo/inject-drift` | Demo-only | Fast-forward synthetic sustained drift for the hackathon demo, implemented |
| `POST` | `/v1/demo/inject-holiday-dip` | Demo-only | Fast-forward a temporary recovered dip (the no-alarm demo beat), implemented |
| `POST` | `/v1/demo/send-tier2-alert` | Demo-only | Send a Tier 2 caregiver alert email for demo/testing, implemented |
| `POST` | `/v1/demo/send-weekly-digest` | Demo-only | Send the weekly user consent-reminder digest for demo/testing, implemented |
| `POST` | `/v1/demo/invite-caregiver` | Demo-only | Mint a caregiver magic link, grant consent, and email the link, implemented |
| `POST` | `/v1/demo/revoke-caregiver-access` | Demo-only | Soft-revoke a user's caregiver access tokens, implemented |
| `GET` | `/caregiver/{token}` | Magic-link token | Server-rendered read-only caregiver dashboard, implemented |
| `GET` | `/health` | None | Health check |

Do not add endpoints that accept raw keystrokes, raw mouse coordinates, or raw text.

## Configuration

`docs/CONFIGURATION.md` is the source of truth for runtime configuration. Keep `.env.example` or equivalent templates aligned with that document once configuration files exist.

## Invariants To Preserve

- The system is non-diagnostic and must avoid clinical certainty language.
- Personal baselines are the unit of comparison; do not introduce population-norm scoring as a user-facing result.
- Raw input events and text are on-device only and ephemeral.
- Cloud persistence may store only anonymous numeric features, baseline statistics, alert events, caregiver mappings, and operational metadata approved in `docs/DATA_GOVERNANCE.md`.
- Absence, travel, holiday dips, and low-usage periods must not be treated as cognitive decline.
- Tier 0 is internal or a quiet self-view trend only; it sends no family alert.
- Tier 2 family alerts require sustained, multi-signal drift and dedup/cooldown behavior.
- Demo shortcuts must be labelled as demo-only and kept out of production paths.

## Security, Privacy, And Data Handling

Read `docs/DATA_GOVERNANCE.md` before changing capture, feature extraction, persistence, logging, analytics, API responses, or notification behavior.

Never log, upload, persist, email, or display:

- Raw text content typed by the user
- Passwords or sensitive field content
- Raw key sequences
- Raw mouse coordinates
- Raw touch coordinates or raw touch paths
- Per-window titles or full foreground app names if they could expose private content

Use plain-language UI labels such as "typing rhythm" for desktop, "finger rhythm" for mobile, "writing clarity", "mouse steadiness", "touch steadiness", and "overall steadiness" instead of raw statistical names.

## Testing Expectations

`docs/TESTING.md` defines the repository testing methodology and quality bar. Use it when deciding which layer should protect a behavior.

When implementation begins, changes should include focused tests for:

- Feature-vector schema compatibility
- Baseline and drift detection calculations
- CUSUM/persistence tier transitions
- Alert deduplication and cooldown behavior
- API validation and error shapes
- Privacy redaction in logs and responses
- Demo-only endpoints or flags staying isolated from production paths

Run the relevant subproject test suite before finishing any code change. For cross-cutting changes, run `bash ./scripts/check.sh --skip-install` after dependencies are installed.

## Deployment Model

Hackathon deployment is a single host with a reverse proxy, one FastAPI process, Postgres, and email delivery. The future scale path is queue-backed alert delivery and horizontally scalable stateless API replicas. Preserve the alert-publishing boundary so detection does not depend on whether delivery is in-process or queue-backed.

## Observability

Logging should prove system health without exposing sensitive data. Prefer coarse operational events:

- Ingestion accepted/rejected counts
- Detection run outcome and tier state
- Alert publish attempts and dedup decisions
- Email provider success/failure

Do not log raw feature payloads unless explicitly approved in `docs/DATA_GOVERNANCE.md` and scrubbed to non-sensitive aggregate values.

## Related Docs

- `AGENTS.md`
- `ARCHITECTURE.md`
- `docs/README.md`
- `docs/DATA_GOVERNANCE.md`
- `docs/API.md`
- `docs/SCHEMAS.md`
- `docs/TESTING.md`
- `docs/CONFIGURATION.md`
