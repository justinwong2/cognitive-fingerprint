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
| `APP_ENV` | `local` | Yes | Desktop, API | Selects runtime mode |
| `API_BASE_URL` | `http://localhost:8080` | Yes | Desktop | API origin for upload and dashboard calls through the local reverse proxy |
| `DATABASE_URL` | None | Yes | API | Postgres connection string |
| `INGESTION_AUTH_SECRET` | None | Yes | API | Shared secret or temporary device-auth credential for hackathon ingestion |
| `EMAIL_PROVIDER` | `mailpit` | No | API | Email backend. Supported values: `mailpit` for local capture or `ses` for real delivery |
| `EMAIL_FROM` | None | In non-local modes | API | Sender address for caregiver alerts |
| `EMAIL_AWS_REGION` | `us-east-1` | For `EMAIL_PROVIDER=ses` | API | AWS region where Amazon SES sender identity is verified |
| `EMAIL_SMTP_HOST` | `localhost` | No | API | SMTP host for the Mailpit/local email sink provider |
| `EMAIL_SMTP_PORT` | `1025` | No | API | SMTP port for the Mailpit/local email sink provider |
| `EMAIL_MIRROR_TO_MAILPIT` | `false` | No | API | Dev-only: when true, also copy every real (e.g. `ses`) send into Mailpit for developer inspection. Keep `false` in production |
| `AWS_ACCESS_KEY_ID` | None | For `EMAIL_PROVIDER=ses` | API | AWS access key used by the AWS SDK credential chain |
| `AWS_SECRET_ACCESS_KEY` | None | For `EMAIL_PROVIDER=ses` | API | AWS secret access key used by the AWS SDK credential chain |
| `AWS_SESSION_TOKEN` | None | For temporary AWS credentials | API | Optional AWS session token used by the AWS SDK credential chain |
| `DEMO_MODE` | `false` | No | Desktop, API | Enables demo-only data and controls |
| `FEATURE_DEMO_DRIFT` | `false` | No | API | Enables synthetic drift injection endpoints |
| `FEATURE_SEMANTIC_COHERENCE` | `false` | No | Desktop | Enables optional local embedding-based coherence feature |
| `LOG_LEVEL` | `info` | No | Desktop, API | Logging verbosity |

## Rules

- Do not add a new environment variable without updating this document.
- Do not include real secrets in examples, docs, logs, screenshots, or committed files.
- Mark whether each value is build-time or runtime once package scaffolds exist.
- Document whether a change requires rebuild, restart, redeploy, or no restart.
- Keep demo-only flags disabled by default.

## Local Development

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

Combined local gate:

```bash
bash ./scripts/check.sh
bash ./scripts/check.sh --skip-install
```

The local compose stack exposes Nginx at `http://localhost:8080`; the API container
listens on `8000` inside the compose network.

Local database URLs:

- From the API container in `docker-compose.yml`: `postgresql://cf_user:cf_password@postgres:5432/cognitive_fingerprint`
- From tools running on the host machine: `postgresql://cf_user:cf_password@localhost:5432/cognitive_fingerprint`

For real email delivery through Amazon SES, use `EMAIL_PROVIDER=ses`, set
`EMAIL_FROM` to an SES-verified sender identity, set `EMAIL_AWS_REGION` to that
identity's SES region, and provide AWS credentials through the standard AWS SDK
environment variables, such as `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and
optionally `AWS_SESSION_TOKEN`.

## Secrets And Credentials

Expected sensitive values:

- Database connection strings
- AWS access keys or temporary session tokens
- Device or ingestion auth credentials

Secrets must be loaded from local environment files, secret stores, or deployment configuration. They must not be committed.

## Verification Checklist

- [ ] `APP_ENV` is correct for the deployment target.
- [ ] Demo flags are disabled outside local/demo modes.
- [ ] `DATABASE_URL` points at the intended Postgres instance.
- [ ] Email credentials are present only where real email should send.
- [ ] Logs are configured to avoid raw feature payloads and sensitive content.
- [ ] API auth configuration matches `docs/API.md`.
