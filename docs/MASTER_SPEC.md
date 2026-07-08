# Master Specification

Status: reverse-engineered from the current repository
Date: 2026-07-08
Product: Cognitive Fingerprint

## Purpose

This master spec consolidates the current implementation contracts for Cognitive Fingerprint: architecture, modules, data flow, schemas, APIs, detection, notification behavior, configuration, deployment, and testing. It is implementation-facing. The product-facing requirements live in `docs/PRD.md`.

## System Shape

Cognitive Fingerprint is a Windows-first Electron desktop app plus a Python/FastAPI backend.

The desktop app:

- Gates capture behind local consent.
- Captures keyboard and mouse events in the Electron main process.
- Computes aggregate behavioral features locally.
- Stores local day-state numeric rollups.
- Uploads daily anonymous numeric feature vectors.
- Renders the monitored person's dashboard.
- Polls self-status and can show a local Tier 2 disclosure notification.

The backend:

- Accepts daily aggregate feature vectors.
- Stores vectors and derived detection results in Postgres.
- Runs drift detection against each user's own baseline.
- Serves self-status, dashboard, and caregiver dashboard views.
- Manages authenticated caregiver invite/revoke flows.
- Sends caregiver invites, Tier 2 alerts, and weekly digests.
- Exposes demo-only controls for synthetic drift and recovered-dip scenarios.

## Repository Map

```text
api/                         FastAPI service, detection, persistence, notifications, synthetic harness
api/app/main.py              FastAPI app factory, router registration, startup metadata creation
api/app/routes/              HTTP routes
api/app/detection/           Drift detection library and config loading
api/app/dashboard/           Shared dashboard model builder
api/app/db/                  SQLAlchemy models and repositories
api/app/notifications/       Caregiver access, email rendering/sending, alert publisher
api/app/synthetic/           Synthetic world, evaluation harness, demo seeding
api/config/detection.yaml    Frozen detector v2 configuration
desktop/                     Electron app
desktop/src/main/            Main process, tray/window, consent IPC, upload runtime, polling
desktop/src/features/        Capture, session feature extraction, local linguistic features
desktop/src/sync/            Consent store, day store, API client, session recorder
desktop/src/renderer/        Consent screen and dashboard UI
deploy/                      Hosted demo compose/env templates
docs/                        Canonical product, API, schema, governance, testing docs
tasks/                       Working plans, tuning notes, and handovers
```

## Runtime Architecture

```text
Windows Electron
  -> local consent gate
  -> keyboard/mouse capture
  -> local feature extraction
  -> local day-state rollup
  -> POST /v1/ingest/daily-features

Nginx reverse proxy
  -> FastAPI
    -> SQLAlchemy/Postgres
    -> drift-detector-v2 replay
    -> dashboard model builder
    -> alert publisher
    -> Mailpit or SES provider

Caregiver
  -> email magic link
  -> GET /caregiver/{token}
```

## Trust Boundaries

### Desktop-Only Boundary

Allowed only on device:

- Raw key down/up events.
- Raw mouse coordinates and button events.
- Transient typed text used for local linguistic summaries.
- Local capture/session state.

### Cloud Boundary

Allowed to cross to the API:

- Pseudonymous user/device identifiers.
- Daily aggregate numeric feature vectors.
- Quality metadata.
- Detection tier/results.
- Caregiver mapping and consent fields.
- Account email/display name, password hashes, session-token hashes.
- Alert events and operational metadata.

### Prohibited Everywhere Outside Local Processing

- Raw text.
- Raw key sequences.
- Raw mouse-coordinate streams.
- Window titles.
- Document names.
- Secrets or raw tokens.
- Diagnostic claims.

## Desktop Specification

### Main Process

Key modules:

- `desktop/src/main/index.ts`
- `desktop/src/main/consentIpc.ts`
- `desktop/src/main/dailyFeatureIpc.ts`
- `desktop/src/main/selfStatusPoll.ts`
- `desktop/src/main/tier2Notifier.ts`
- `desktop/src/main/tray.ts`
- `desktop/src/main/window.ts`

Responsibilities:

- Create and manage the Electron window and tray behavior.
- Initialize consent state and local stores.
- Start capture only after consent.
- Stop capture when monitoring is disabled.
- Register IPC for consent, live stats, daily feature upload/readback, caregiver invite, and app reset.
- Start periodic daily-feature flush.
- Poll `/self-status` and show Tier 2 disclosure notifications.

### Capture And Feature Extraction

Key modules:

- `desktop/src/features/capture.ts`
- `desktop/src/features/session.ts`
- `desktop/src/features/linguistic.ts`
- `desktop/src/features/linguisticMetrics.ts`
- `desktop/src/features/textBuffer.ts`
- `desktop/src/sync/sessionRecorder.ts`
- `desktop/src/sync/dayStore.ts`

Feature extraction rules:

- A session closes after idle timeout.
- Keystroke features include hold times, flight times, typing speed, backspace rate, and pause rate.
- Mouse features include movement speed, speed variability, path efficiency, pause count/duration, click rate, and movement episode count.
- Usage features include active minutes, session count, mean session length, and routine variability.
- Linguistic features are computed locally using classic NLP where text is available.
- `semantic_coherence_global` is schema-defined but deferred unless a local embedding path is implemented.
- Text buffers are transient and must not be uploaded.

### Local Persistence

Desktop may persist:

- Consent state under Electron `userData`.
- Local setup profile.
- Generated device ID.
- Day-state numeric session summaries.
- Non-sensitive local settings.

Desktop must not persist:

- Typed text.
- Raw keycodes or key sequences.
- Raw mouse coordinates.
- Window titles or document names.
- Secrets beyond runtime configuration needed for upload.

### Renderer

Key modules:

- `desktop/src/renderer/consent.ts`
- `desktop/src/renderer/app.ts`
- `desktop/src/renderer/styles.css`

Views and functions:

- First-run consent/setup screen.
- Dashboard shell with monitoring status and group summaries.
- Latest-vector and history readback.
- Overall steadiness visualization.
- Monthly trend proxy rendering.
- Live local stats.
- Settings/caregiver summary.
- Detection rules explanation.
- Developer/demo operational controls.

Renderer constraints:

- Use plain-language labels and non-diagnostic copy.
- Render calibration and null composite scores as unscored/gaps.
- Do not render raw keys, text, or coordinates.

## API Specification

### App Initialization

`api/app/main.py` creates the FastAPI app, registers exception handlers, creates database metadata during lifespan startup, and includes route modules.

Health endpoint:

- `GET /health`

### Auth Routes

Module: `api/app/routes/auth.py`

Routes:

- `POST /v1/auth/signup`
- `POST /v1/auth/signin`
- `POST /v1/auth/login`
- `POST /v1/auth/signout`
- `GET /v1/auth/me`

Behavior:

- Passwords are stored as salted PBKDF2-SHA256 hashes.
- Sessions are opaque bearer tokens; only token hashes are stored.
- Signout revokes the presented session.
- Invalid credentials must not reveal whether the email exists.

### Daily Feature Routes

Module: `api/app/routes/daily_features.py`

Routes:

- `POST /v1/ingest/daily-features`
- `GET /v1/users/{user_id}/daily-features/latest`
- `GET /v1/users/{user_id}/daily-features`

Ingestion behavior:

- Requires `Authorization: Bearer <INGESTION_AUTH_SECRET>`.
- Validates `DailyFeatureVectorRequest`.
- Rejects prohibited raw-content keys anywhere in the JSON object.
- Requires feature-group values to be safe numeric metrics.
- Upserts into `daily_feature_vectors`.
- Replays stored user history through drift detector v2.
- Upserts detection verdicts into `daily_detection_results`.
- Returns `202` with accepted status and tier when detection succeeds.
- Logs detection failure but keeps the accepted daily vector.

### Self-Status Route

Module: `api/app/routes/self_status.py`

Route:

- `GET /v1/users/{user_id}/self-status`

Behavior:

- Returns latest tier and caregiver disclosure.
- Uses persisted detection result when available.
- Falls back to shared dashboard replay logic for older histories.
- Returns `404` when no daily history exists.
- Reports caregiver sharing only after a Tier 2 email was actually sent for the current episode.

### Dashboard Route

Module: `api/app/routes/dashboard.py`

Route:

- `GET /v1/users/{user_id}/dashboard`

Behavior:

- Builds a `DashboardModel` from stored daily vectors and detector v2 replay.
- Returns calibration state while usable history is below baseline window.
- Returns tier, status copy, group drift chips, overall steadiness series, monthly trend proxy, and caregiver disclosure.
- Uses the same computation as the caregiver dashboard.

### Caregiver Routes

Modules:

- `api/app/routes/caregivers.py`
- `api/app/routes/caregiver.py`

Routes:

- `POST /v1/caregivers/invite`
- `POST /v1/caregivers/revoke`
- `GET /caregiver/{token}`

Behavior:

- Invite/revoke require authenticated user bearer token.
- Invite derives `user_id` from the session, not the request body.
- Invite request uses `display_name` for the monitored person and optional `caregiver_name` for the caregiver viewer label.
- Raw magic-link token is delivered only by email.
- Token hash is stored in Postgres.
- Caregiver dashboard is read-only.
- Unknown, expired, and revoked tokens render the same inactive-link response.

### Demo Routes

Module: `api/app/routes/demo.py`

Routes:

- `POST /v1/demo/register-caregiver`
- `POST /v1/demo/invite-caregiver`
- `POST /v1/demo/revoke-caregiver-access`
- `POST /v1/demo/inject-drift`
- `POST /v1/demo/inject-holiday-dip`
- `POST /v1/demo/send-tier2-alert`
- `POST /v1/demo/send-weekly-digest`

Behavior:

- Available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`.
- Demo drift and holiday-dip injection use synthetic histories.
- Demo Tier 2 alert route builds a request-supplied event and does not read detector state.
- Demo routes must not be available in production mode.

## Data Model

### API Request/Response Schemas

Canonical schema file: `docs/SCHEMAS.md`

Primary public models:

- `DailyFeatureVector`
- `DailyFeatureReadback`
- `DailyFeatureHistoryReadback`
- `DetectionResult`
- `DashboardModel`
- `CaregiverMapping`
- `CaregiverAccessToken`
- `AppUser`
- `AuthSession`
- `AlertEvent`
- `WeeklyDigestEmail`

### Persistence Tables

Implemented SQLAlchemy model/repository surfaces include:

- `daily_feature_vectors`
- `daily_detection_results`
- `caregiver_mappings`
- `caregiver_access_tokens`
- `alert_events`
- `auth_users`
- `auth_sessions`

Core persistence rules:

- `daily_feature_vectors` is unique on `(user_id, date)`.
- `daily_detection_results` is unique on `(user_id, date)`.
- Feature groups are stored as JSON/JSONB aggregate values.
- Detection result details are derived values only.
- Caregiver token and auth session raw tokens are never stored, only hashes.
- `CaregiverMapping.display_name` identifies the monitored person in email copy; `caregiver_name` identifies the caregiver in the shared dashboard viewer label.

## Feature Schema

### Feature Groups

`keystroke`:

- `flight_time_median_ms`
- `flight_time_iqr_ms`
- `hold_time_median_ms`
- `hold_time_iqr_ms`
- `typing_speed_keys_per_min`
- `backspace_rate_per_100_keys`
- `pause_rate_per_100_keys`

`mouse`:

- `movement_speed_mean`
- `movement_speed_variability`
- `path_efficiency`
- `pause_count`
- `pause_duration_mean_ms`
- `click_rate_per_min`
- `movement_count`

`usage`:

- `active_minutes`
- `session_count`
- `session_length_mean_minutes`
- `routine_variability`

`linguistic`:

- `idea_density_per_10_words`
- `mattr`
- `pronoun_noun_ratio`
- `mean_sentence_length_words`
- `self_correction_rate_per_100_words`
- `semantic_coherence_global`

### Prohibited Ingestion Keys

The API rejects these keys anywhere in the submitted JSON object:

- `text`
- `raw_text`
- `keys`
- `key_sequence`
- `mouse_coordinates`
- `window_title`
- `document_name`

## Detection Specification

### Current Detector

Current configured detector: `drift-detector-v2`

Relevant modules:

- `api/app/detection/detector_v2.py`
- `api/app/detection/service.py`
- `api/app/detection/types.py`
- `api/app/detection/config.py`
- `api/config/detection.yaml`

### Streaming Contract

```python
start_user() -> None
observe_day(day: DailyFeatureVectorRequest) -> DetectionResult
```

One fresh detector stream is used per user replay. Days are fed in chronological order.

### Configured Detection Values

From `api/config/detection.yaml`:

- `schema_version`: `2026-07-07`
- `baseline.baseline_usable_days`: `42`
- `baseline.sd_floor`: `0.001`
- `baseline.covariance_shrinkage`: `0.90`
- `cusum.allowance_k`: `0.60`
- `cusum.h_feature`: `12.00`
- `cusum.h_composite`: `12.00`
- `tiers.group_alarm_min_metrics`: `2`
- `tiers.tier1_sustain_days`: `1`
- `tiers.tier2_min_groups`: `3`
- `tiers.tier2_sustain_days`: `3`
- `recovery.recovery_band`: `1.50`
- `recovery.recovery_days`: `7`

Eligible Tier 2 groups:

- `keystroke`
- `mouse`
- `linguistic`

Context/common-mode group:

- `usage`, visible to the model and UI but not eligible to confirm Tier 2 independently.

### Algorithm Summary

1. Collect usable baseline days.
2. Ignore thin/unusable days for baseline, CUSUM, sustain, and recovery counters.
3. Convert metrics to direction-corrected evidence where positive means more concerning relative to the user's own baseline.
4. Use detector v2's whitened/group-pooled evidence and common-mode rejection.
5. Accumulate evidence through CUSUM.
6. Mark a group drifting when enough group metrics alarm.
7. Promote Tier 1 on sustained composite evidence.
8. Promote Tier 2 only when composite evidence and enough eligible groups persist.
9. Use recovery reset after sustained return to the baseline band.
10. Track episode identity for alert deduplication.

### Tier Semantics

- `tier_0`: no active sustained drift episode, or calibration/internal accumulator state.
- `tier_1`: moderate sustained drift; self-view/digest only.
- `tier_2`: strong sustained multi-signal drift; eligible for opt-in caregiver alert.

### Detection Constraints

- Not diagnostic.
- Not supervised.
- Not cross-person.
- Not clinical validation.
- Synthetic thresholds are engineering parameters, not medical cutoffs.

## Dashboard Specification

Module: `api/app/dashboard/model.py`

`DashboardModel` fields:

- `user_id`
- `calibrating`
- `usable_day_count`
- `baseline_usable_days`
- `tier`
- `status`
- `groups`
- `overall_steadiness`
- `monthly_trend_proxy`
- `caregiver_disclosure`

Rules:

- While calibrating, `tier` and `status` are null.
- `overall_steadiness` includes one point per stored day.
- `composite_z` is null for unscored days.
- Group labels are plain language.
- `usage` is shown as context, not independent change evidence.
- Monthly trend proxy is exploratory and non-diagnostic.
- User and caregiver dashboards must use the same computation.

## Notification Specification

Key modules:

- `api/app/notifications/provider.py`
- `api/app/notifications/invite.py`
- `api/app/notifications/digest.py`
- `api/app/notifications/renderer.py`
- `api/app/notifications/alerting.py`
- `api/app/notifications/publisher.py`
- `api/app/notifications/caregivers.py`
- `api/app/notifications/caregiver_access.py`

### Email Providers

Supported providers:

- Mailpit SMTP for local development.
- Amazon SES for hosted demo.
- Composite provider can mirror to Mailpit when configured.

### Tier 2 Alert Flow

1. Build event from detection result, user ID, date, and caregiver mapping.
2. Dedup key is episode-based.
3. Reserve dedup key.
4. Send rendered email.
5. Record sent or failed result.

### Copy Rules

Email and dashboard copy must:

- Use calm plain language.
- Say the event is not a diagnosis.
- Suggest a caring conversation or check-up.
- Avoid raw statistics in email.
- Avoid clinical certainty.

## Synthetic Data And Evaluation

Key modules:

- `api/app/synthetic/world.py`
- `api/app/synthetic/harness.py`
- `api/app/synthetic/metrics.py`
- `api/app/synthetic/seed_demo.py`
- `api/app/synthetic/oracle_detector.py`
- `api/app/synthetic/stub_detector.py`

Synthetic generator responsibilities:

- Produce stable, drift, and confound cohorts.
- Model per-user heterogeneity, weekday/weekend rhythm, autocorrelated noise, correlated features, outliers, absent/thin days, irregular domain drift, and recovered confounds.
- Keep generator code world-first and independent from detector thresholds.
- Serialize emitted days through the real `DailyFeatureVectorRequest` model.

Evaluation profiles:

- `tune`: threshold search.
- `report`: held-out reporting.

Rules:

- Tune and report seeds are code-owned and disjoint.
- Effectiveness metrics belong in labeled reports, not CI assertions.
- Synthetic evaluation cannot prove real cognitive-decline shape.

## Configuration

Primary variables:

- `APP_ENV`
- `DATABASE_URL`
- `INGESTION_AUTH_SECRET`
- `API_BASE_URL`
- `DEMO_MODE`
- `FEATURE_DEMO_DRIFT`
- `EMAIL_PROVIDER`
- `EMAIL_FROM`
- `EMAIL_AWS_REGION`
- `EMAIL_SMTP_HOST`
- `EMAIL_SMTP_PORT`
- `EMAIL_MIRROR_TO_MAILPIT`
- `CAREGIVER_BASE_URL`
- `CAREGIVER_TOKEN_TTL_DAYS`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_SESSION_TOKEN`
- `LOG_LEVEL`

Environment files:

- Root `.env` for local backend stack.
- `api/.env` for direct FastAPI development.
- `desktop/.env` for Electron runtime.
- `deploy/env.api.aws.example` for hosted demo.

Critical invariant:

- Desktop `INGESTION_AUTH_SECRET` must match the API target's ingestion secret.

## Deployment Specification

### Local Development

Stack:

- Electron app runs directly on Windows.
- Docker Compose runs FastAPI, Nginx, Postgres, and Mailpit.
- Nginx exposes the API at `http://localhost:8000`.
- Mailpit UI runs at `http://localhost:8025`.

Primary command:

```powershell
docker compose up --build
```

Desktop command:

```powershell
cd desktop
npm ci
npm run dev
```

### Hosted Demo

Stack:

- Public Linux host.
- Nginx reverse proxy with TLS files mounted.
- FastAPI container.
- Amazon RDS PostgreSQL via `DATABASE_URL`.
- Amazon SES for email.
- Windows Electron desktop app points at the public `API_BASE_URL`.

Compose file:

- `deploy/docker-compose.aws.yml`

## Development And Test Commands

Root:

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

Synthetic evaluation:

```powershell
cd api
uv run python -m app.synthetic evaluate --profile tune --detector drift
uv run python -m app.synthetic evaluate --profile report --detector drift
```

Demo seed:

```powershell
cd api
$env:API_BASE_URL = "https://cognitive-fingerprint.work.gd"
$env:INGESTION_AUTH_SECRET = "<same-secret-as-api-and-desktop>"
uv run python -m app.synthetic seed-demo --scenario stable --user-id usr_demo_001 --device-id dev_demo_001
```

## Quality Bar

Tests should cover:

- Pure feature and detection logic.
- Schema validation and prohibited fields.
- API route auth, validation, and response shape.
- Desktop API client and local stores.
- Privacy boundary absences.
- Demo endpoint mode gating.
- Caregiver consent, token hashing, expiry, revoke, and alert dedup.
- Dashboard copy and model shape.
- Synthetic generator determinism, tune/report split, and metric math.

Routine tests should avoid:

- Real network calls.
- Real email delivery.
- Real cloud credentials.
- Wall-clock dependence.
- Raw sensitive fixture data.

## Current Implementation Status

Implemented:

- Consent-gated Electron runtime.
- Local capture, session feature extraction, and daily feature rollup.
- Local linguistic feature block using classic NLP.
- API ingestion, persistence, detection replay, latest/history readback.
- Auth signup/signin/signout/me.
- Self-status and dashboard model.
- Caregiver invite/revoke and magic-link dashboard.
- Demo routes for caregiver registration, synthetic drift, recovered dip, Tier 2 email, weekly digest.
- Mailpit and SES email providers.
- Synthetic world and evaluation harness.
- Local and hosted compose files.

Known gaps:

- Desktop starts with consent/setup, not full signup/signin onboarding.
- Rate limits are not specified.
- Retention/deletion policy is not implemented.
- Production migrations and rollback procedures are not defined.
- Alert delivery is still single-process/background-task oriented.
- Detection report notes show sensitivity remains below target.
- Clinical validation remains future work.

## Change Control

When changing behavior:

- API contract changes update `docs/API.md`.
- Schema/persistence changes update `docs/SCHEMAS.md`.
- Privacy or consent changes update `docs/DATA_GOVERNANCE.md`.
- Runtime/config changes update `docs/CONFIGURATION.md`.
- Test methodology changes update `docs/TESTING.md`.
- Product scope changes update `docs/PRD.md`.
- Architecture or implementation-boundary changes update this file and `ARCHITECTURE.md`.
