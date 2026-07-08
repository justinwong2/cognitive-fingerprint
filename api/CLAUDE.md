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
uv run python -m app.synthetic evaluate --profile tune --detector drift-v2   # shipped detector
uv run python -m app.synthetic evaluate --profile tune --detector drift      # v1, kept for comparison
uv run python -m app.synthetic evaluate --profile tune --detector stub
uv run python -m app.synthetic evaluate --profile tune --detector oracle   # detectability bound; tune-only
uv run python -m app.synthetic evaluate --profile tune --detector drift-v2 --set detection.cusum.h_feature=16
```

The report profile is the held-out set. It was spent ONCE at M3-rework Phase D
(2026-07-07, results in `tasks/m3-report-run-writeup.md`); do not run it again
without a new pre-registration decision recorded in `tasks/`.

Tune-profile analysis scripts (never run these against the report profile):

```bash
uv run python scripts/sweep.py            # detection-config grid search (edit GRID between stages)
uv run python scripts/oracle_sweep.py     # oracle-bound threshold sweep + per-magnitude ceiling table
uv run python scripts/summarize_reports.py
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
app/detection/       Baselines, whitened/pooled scoring, CUSUM, tiers, episodes
app/db/              Persistence models and repositories
app/notifications/   Alert publisher, caregiver directory + access tokens, dedup, digest/invite/email adapters
app/synthetic/       Synthetic world generator (multi-latent factor model), evaluation
                     harness, oracle detectability bound (eval-only), demo seeding
app/main.py          FastAPI app factory and `/health` endpoint
emails/              Build-time-only Node workspace: MJML source -> compiled HTML
tests/               API and detection tests
config/detection.yaml
                     File-based M3 detection thresholds and direction table
```

Detection path map:

```text
app/detection/types.py      Tier, TierState, DetectionResult, Detector protocol
app/detection/config.py     Pydantic detection config loader and config hash
app/detection/baseline.py   Frozen personal baseline and shrunk covariance
app/detection/scoring.py    Direction correction, Mahalanobis, composite z
app/detection/cusum.py      CUSUM accumulator shared by features and composite
app/detection/tiers.py      Group gates, sticky tiers, recovery-reset, episodes
app/detection/detector.py   DriftDetector, name drift-detector-v1 (comparison only)
app/detection/detector_v2.py
                            DriftDetectorV2, name drift-detector-v2 - the SHIPPED
                            detector (M3-rework Checkpoint 3): whitened innovations,
                            group-pooled evidence, regularized reference SDs,
                            common-mode rejection via the multisignal-excluded
                            (usage) channel, domain-AND tier gate
```

## Data Flow

1. Validate incoming daily aggregate feature vector.
2. Reject prohibited raw-content fields.
3. Store valid aggregate payload.
4. Replay the user's full stored vector history through a fresh detector
   (`app/detection/trajectory.py`), streaming baseline → whitened innovations →
   CUSUM → tier state day by day.
5. Persist one detection result per day to the `detection_results` table
   (`app/db/detection_results.py`) — the durable drift trajectory. Ingest does
   **not** send any caregiver email.
6. Reads use the persisted results: `self-status` returns the latest tier plus
   `alert_available`; `detection/trajectory` returns the whole series.
7. A Tier 2 caregiver email is sent only when the monitored person triggers it via
   `POST /v1/users/{user_id}/tier2-alert/send` (consent required), through the alert
   publisher. The publisher's per-episode dedup key keeps one sustained episode to a
   single email. The demo endpoints schedule through the same publisher seam.

## Invariants

- Do not accept endpoints for raw text, raw keys, or raw mouse coordinates.
- Detection compares users to their own baselines only.
- Alert publishing must stay behind a narrow interface so it can move from in-process to queue-backed delivery later.
- Demo drift endpoints are local/demo only and synthetic-data only.
- API responses use plain-language labels and avoid diagnostic claims.
- Caregiver email sends require opt-in consent state before production use.

## Runtime Configuration

Configuration owner: `docs/CONFIGURATION.md`.

Detection thresholds, the 24-row direction table (keystroke 7, mouse 7,
usage 4, linguistic 6), group eligibility, recovery settings, and tuned CUSUM
knobs live in `api/config/detection.yaml`. They are
file-based config, not environment variables. Use the synthetic `evaluate`
CLI's repeatable `--set world...` and `--set detection...` overrides for tune
profile sweeps; reports record applied overrides and config hashes.

Expected API variables:

- `APP_ENV`
- `DATABASE_URL`
- `INGESTION_AUTH_SECRET`
- `EMAIL_PROVIDER`
- `EMAIL_FROM`
- `EMAIL_AWS_REGION`
- `EMAIL_SMTP_HOST`
- `EMAIL_SMTP_PORT`
- `CAREGIVER_BASE_URL`
- `CAREGIVER_TOKEN_TTL_DAYS`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_SESSION_TOKEN`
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
- Detection mechanics from `../docs/specs/2026-07-06-detection-engine.md`; tests
  use injected fixture configs and do not assert tuned effectiveness from
  `config/detection.yaml`.
- Alert dedup prevents repeated emails for the same episode.
- Demo endpoints are disabled when flags are off.
- Weekly digest copy reminds the monitored person that monitoring is active and whether
  caregiver sharing is active, without exposing raw metrics in email.

## Related Files

- `../CLAUDE.md`
- `../ARCHITECTURE.md`
- `../docs/DATA_GOVERNANCE.md`
- `../docs/API.md`
- `../docs/SCHEMAS.md`
- `../docs/specs/2026-07-04-hackathon-mvp-design.md`
- `../docs/specs/2026-07-05-synthetic-data.md`
- `../docs/specs/2026-07-06-detection-engine.md`
- `config/detection.yaml`
