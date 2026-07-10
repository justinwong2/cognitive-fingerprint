# Configuration Reference

This document is the source of truth for runtime configuration. The project is currently scaffolded, so the variables below define the intended configuration contract. When code introduces a variable, keep this document and the example environment file aligned with the implementation.

## Runtime Modes

| Mode | Purpose | Notes |
|------|---------|-------|
| `local` | Developer machine with local API and local database | Demo-only controls may be enabled explicitly |
| `demo` | Hackathon demo deployment | Synthetic data and drift injection can be enabled |
| `production` | Real user deployment | Demo endpoints disabled, stricter logging and auth required |

## Environment Variables

| Variable | Default | Required | Scope | Purpose |
|----------|---------|----------|-------|---------|
| `APP_ENV` | `demo` | Yes | Desktop, API | Selects runtime mode |
| `API_BASE_URL` | `http://localhost:8000` | Yes | Desktop | API origin for upload and dashboard calls |
| `DATABASE_URL` | Compose local Postgres URL in root stack | Yes | API | Postgres connection string |
| `INGESTION_AUTH_SECRET` | `local-dev-secret` in root stack | Yes | Desktop, API | Shared secret or temporary device-auth credential for hackathon ingestion |
| `EMAIL_PROVIDER` | `ses` | No | API | Email backend. Supported values include `ses` for real delivery and `mailpit` for isolated test runs |
| `EMAIL_FROM` | `alerts@cognitive-fingerprint.work.gd` | In non-local modes | API | Sender address for caregiver alerts |
| `EMAIL_AWS_REGION` | `ap-southeast-1` | For `EMAIL_PROVIDER=ses` | API | AWS region where Amazon SES sender identity is verified |
| `EMAIL_SMTP_HOST` | `localhost` | No | API | SMTP host for the Mailpit/local email sink provider |
| `EMAIL_SMTP_PORT` | `1025` | No | API | SMTP port for the Mailpit/local email sink provider |
| `EMAIL_MIRROR_TO_MAILPIT` | `false` | No | API | Dev-only: when true, also copy every real (e.g. `ses`) send into Mailpit for developer inspection. Keep `false` in production |
| `CAREGIVER_BASE_URL` | `https://cognitive-fingerprint.work.gd` | In non-local modes | API | Public origin used to build caregiver magic links (`{base}/caregiver/{token}`). Must be HTTPS in production |
| `CAREGIVER_TOKEN_TTL_DAYS` | `30` | No | API | Lifetime of a caregiver magic-link token in days; `0` disables expiry (revocation still applies) |
| `AUTH_SESSION_TTL_HOURS` | `720` | No | API | Lifetime of user signup/signin bearer sessions in hours |
| `AWS_ACCESS_KEY_ID` | None | For `EMAIL_PROVIDER=ses` | API | AWS access key used by the AWS SDK credential chain |
| `AWS_SECRET_ACCESS_KEY` | None | For `EMAIL_PROVIDER=ses` | API | AWS secret access key used by the AWS SDK credential chain |
| `AWS_SESSION_TOKEN` | None | For temporary AWS credentials | API | Optional AWS session token used by the AWS SDK credential chain |
| `DEMO_MODE` | `false` | No | Desktop, API | Enables demo-only data and controls |
| `FEATURE_DEMO_DRIFT` | `false` | No | API | Enables synthetic drift injection endpoints |
| `FEATURE_SEMANTIC_COHERENCE` | `false` | No | Desktop | Enables optional local embedding-based coherence feature |
| `LOG_LEVEL` | `info` | No | Desktop, API | Logging verbosity |

## File-Based Configuration

Detection-engine thresholds are not environment variables. The M3 detector reads
`api/config/detection.yaml` through `app.detection.config.load_detection_config()`.
That file owns:

- Baseline freeze settings and covariance shrinkage.
- CUSUM allowance and feature/composite thresholds.
- Tier sustain gates, multi-signal group eligibility, and recovery-reset gates.
- The 18-row metric direction table with source tags.

Use the synthetic evaluation CLI's repeatable `--set` overrides for tune-profile
sweeps instead of editing YAML for every trial:

```bash
cd api
uv run python -m app.synthetic evaluate --profile tune --detector drift --set detection.cusum.h_composite=250
```

After choosing a plateau, freeze the selected values into
`api/config/detection.yaml`, then run the report profile once. Detection config
changes require rerunning the detector or evaluation process that loaded the
file. They do not require adding env vars.

## Rules

- Do not add a new environment variable without updating this document.
- Do not include real secrets in examples, docs, logs, screenshots, or committed files.
- Mark whether each value is build-time or runtime once package scaffolds exist.
- Document whether a change requires rebuild, restart, redeploy, or no restart.
- Keep demo-only flags disabled by default.

## Local Development

The default local path is Docker Compose for the backend stack and Electron on
the Windows host:

- Root `.env` is consumed by `docker compose` from the repo root.
- Root `docker-compose.yml` provides local defaults for `DATABASE_URL` and
  `INGESTION_AUTH_SECRET`, so root `.env` only needs demo/email overrides.
- Local Compose starts FastAPI, Nginx, Postgres, and Mailpit.
- The API is exposed at `http://localhost:8000`.
- Mailpit is exposed at `http://localhost:8025`.
- `desktop/.env` is consumed by the desktop dev wrapper before it starts
  Electron/Vite. It should point `API_BASE_URL` at either the hosted API or the
  local API.
- `INGESTION_AUTH_SECRET` must match whichever API `desktop/.env` points at.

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
npm run build
npm run check
```

Mobile commands:

```bash
cd mobile
npm ci
npm run start
npm run check
```

The mobile clone currently has no runtime environment variables. It keeps
finger/touch summaries local until a mobile API contract is added.

Combined quality gate:

```bash
bash ./scripts/check.sh
bash ./scripts/check.sh --skip-install
```

## AWS Demo Deployment

The AWS demo deployment uses `deploy/docker-compose.aws.yml` on a public Linux
host. That compose file runs only Nginx and the FastAPI container; Postgres is
Amazon RDS via `DATABASE_URL`, and real email delivery is Amazon SES via
`EMAIL_PROVIDER=ses`.

Deployment templates:

- `deploy/env.api.aws.example` - copy to `deploy/.env.aws` or `.env` on the AWS
  host and fill with real RDS, SES, caregiver URL, and ingestion-secret values.
- `desktop/env.aws.example` - copy to `desktop/.env` before running or building
  the Windows demo app against the public AWS API.

For hosted Postgres, include SSL mode in `DATABASE_URL`, for example:

```text
postgresql+psycopg://cf_app:<password>@<rds-endpoint>:5432/cognitive_fingerprint?sslmode=require
```

`CAREGIVER_BASE_URL` and desktop `API_BASE_URL` must point at the same public
API origin so caregiver magic links and desktop uploads hit the deployed stack.
See `docs/deployment/aws-demo.md` for the ordered runbook.

For real email delivery through Amazon SES, use `EMAIL_PROVIDER=ses`, set
`EMAIL_FROM` to an SES-verified sender identity, set `EMAIL_AWS_REGION` to that
identity's SES region, and provide AWS credentials through the standard AWS SDK
environment variables, such as `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and
optionally `AWS_SESSION_TOKEN`.

For the desktop upload pipeline, set the same `INGESTION_AUTH_SECRET` for the
API and the Electron main process. The desktop upload/readback client consumes
`API_BASE_URL`, which defaults to `http://localhost:8000` (matching the local
Compose stack) unless `desktop/.env` overrides it to point at the hosted API.

## Secrets And Credentials

Expected sensitive values:

- Database connection strings
- AWS access keys or temporary session tokens
- Device or ingestion auth credentials
- User bearer session tokens

Secrets must be loaded from local environment files, secret stores, or deployment configuration. They must not be committed.

## Verification Checklist

- [ ] `APP_ENV` is correct for the deployment target.
- [ ] Demo flags are disabled outside local/demo modes.
- [ ] `DATABASE_URL` points at the intended Postgres instance.
- [ ] Email credentials are present only where real email should send.
- [ ] Logs are configured to avoid raw feature payloads and sensitive content.
- [ ] API auth configuration matches `docs/API.md`.
