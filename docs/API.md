# API Reference

This document is the source of truth for API contracts.

## Conventions

- Versioned API routes live under `/v1`.
- Payloads use JSON.
- Timestamps use ISO 8601 UTC strings.
- Public responses use plain, non-diagnostic language.
- API routes must not accept raw text, raw key sequences, or raw mouse coordinates.

## Authentication

Implemented hackathon approach:

- `POST /v1/ingest/daily-features` requires `Authorization: Bearer <INGESTION_AUTH_SECRET>`.
- User/caregiver auth for dashboard views before real deployment.
- Demo endpoints available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`.

Missing or invalid ingestion credentials return the standard error shape with
`code: "unauthorized"` and no stack trace, token, or raw payload detail.

## Error Shape

Planned error response:

```json
{
  "error": {
    "code": "validation_error",
    "message": "The request could not be processed.",
    "request_id": "req_123"
  }
}
```

Do not return stack traces or sensitive validation details to clients.

## Endpoints

| Method | Path | Auth | Rate Limit | Purpose |
|--------|------|------|------------|---------|
| `GET` | `/health` | None | TBD | Health check, implemented |
| `POST` | `/v1/ingest/daily-features` | Bearer `INGESTION_AUTH_SECRET` | TBD | Upload one daily aggregate feature vector |
| `GET` | `/v1/users/{user_id}/daily-features/latest` | None in M1 | TBD | Return the latest stored daily aggregate vector for in-app readback |
| `GET` | `/v1/users/{user_id}/detection/latest` | None in M1 | TBD | Replay stored daily aggregates through the detector and return latest tier/CUSUM status |
| `GET` | `/v1/users/{user_id}/dashboard` | User/caregiver auth TBD | TBD | Return dashboard trend and current tier state, planned (not yet implemented) |
| `POST` | `/v1/demo/register-caregiver` | Demo-only | Local/demo only | Register a user's caregiver mapping and consent, implemented |
| `POST` | `/v1/demo/inject-drift` | Demo-only | Local/demo only | Fast-forward synthetic sustained drift, implemented |
| `POST` | `/v1/demo/inject-holiday-dip` | Demo-only | Local/demo only | Fast-forward temporary recovered dip, implemented |
| `POST` | `/v1/demo/send-tier2-alert` | Demo-only | Local/demo only | Send a Tier 2 caregiver alert email for demo/testing |

## `GET /health`

Returns coarse service status for local checks and deployment probes.

Response:

```json
{
  "status": "ok",
  "service": "cognitive-fingerprint-api",
  "version": "0.1.0"
}
```

## `POST /v1/ingest/daily-features`

Accepts one daily aggregate feature vector. The payload must contain only numeric aggregates and pseudonymous identifiers.

Request schema owner: `docs/SCHEMAS.md#dailyfeaturevector`.

Request headers:

```http
Authorization: Bearer <INGESTION_AUTH_SECRET>
```

Implemented behavior:

- Validate schema and reject raw-content fields.
- Store the daily aggregate in Postgres using typed columns plus JSONB `feature_groups`.
- Upsert on `(user_id, date)` so repeated demo flushes update the same daily row.
- Return accepted status. Production persisted detection/tier summaries are out of M1 scope.

Success response (`202`):

```json
{
  "status": "accepted",
  "user_id": "usr_demo_001",
  "date": "2026-07-04"
}
```

## `GET /v1/users/{user_id}/daily-features/latest`

Returns the latest stored daily feature vector for the in-app Electron dashboard
readback. This is a lightweight M1 JSON readback endpoint, not the future
`DashboardSummary` contract.

Response:

```json
{
  "user_id": "usr_demo_001",
  "daily_feature": {
    "user_id": "usr_demo_001",
    "device_id": "dev_11111111-2222-4333-8444-555555555555",
    "date": "2026-07-04",
    "schema_version": "2026-07-04",
    "feature_groups": {
      "keystroke": {
        "typing_speed_keys_per_min": 180.0
      },
      "mouse": {
        "movement_speed_mean": 420.0
      },
      "usage": {
        "active_minutes": 96.0
      }
    },
    "quality": {
      "usable_day": true,
      "session_count": 4,
      "source": "captured_local"
    }
  }
}
```

## `GET /v1/users/{user_id}/detection/latest`

Returns latest detector status by replaying the user's stored daily aggregate
vectors in date order through `drift-detector-v1`. This endpoint computes on
request from aggregate history; it does not accept or expose raw input events.

Response:

```json
{
  "user_id": "usr_demo_001",
  "status": "collecting_baseline",
  "detector": "drift-detector-v1",
  "observed_on": "2026-07-04",
  "tier": "tier_0",
  "composite_z": 0.0,
  "composite_cusum_level": 0.0,
  "composite_cusum_threshold": 250.0,
  "feature_cusum_threshold": 85.0,
  "per_feature_cusum_levels": {},
  "feature_group_drift_status": {},
  "drifting_feature_groups": [],
  "baseline_usable_days": 21,
  "usable_days_observed": 1,
  "missing_metrics": []
}
```

`status` values:

- `collecting_baseline`: stored usable history has not reached the configured baseline window.
- `ready`: baseline has enough usable days and CUSUM/tier values are meaningful.
- `unavailable`: stored vectors are missing one or more metrics required by the active detection config.

The desktop app uses this response to color raw aggregate values only when
`status` is `ready`, based on each metric's CUSUM level relative to
`feature_cusum_threshold`.

## `GET /v1/users/{user_id}/dashboard`

Returns the self/caregiver dashboard summary.

Response schema owner: `docs/SCHEMAS.md#dashboardsummary`.

Status: **planned, not yet implemented.** The route is not registered in
`api/app/main.py`, and there is no detection-results persistence to back it —
`api/app/detection/` is pure computation and ingestion does not store detection
outputs. Implementing this endpoint requires persisting detection results plus a
`DashboardSummary` schema and route with tests.

Planned behavior:

- Return overall steadiness trend.
- Return plain-language feature group trends.
- Return current alert tier and non-alarming copy.
- Hide technical statistics unless a developer/debug mode explicitly allows them.

## `POST /v1/demo/register-caregiver`

Registers (or updates) the caregiver mapping and consent state for a user, so the Tier 2
auto-trigger on `/v1/ingest/daily-features` and `/v1/demo/inject-drift` can deliver an alert.
Demo/test-only: production caregiver onboarding and consent capture are future work and must
carry real authentication. Available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`;
returns `404` otherwise.

Request body (only `caregiver_email` is required):

```json
{
  "user_id": "usr_demo_001",
  "caregiver_email": "caregiver@example.com",
  "display_name": "Mum",
  "consent": true,
  "dashboard_url": "https://cognitive-fingerprint.local/dashboard/demo"
}
```

Response:

```json
{ "user_id": "usr_demo_001", "consent": true }
```

## `POST /v1/demo/inject-drift`

Fast-forwards synthetic sustained multi-signal drift for the requested demo user. It uses
`app.synthetic` demo history and drives `main`'s `DriftDetector` until the final demo state.
Applies the Tier 2 auto-trigger, so a caregiver registered via
`/v1/demo/register-caregiver` (with consent) receives the alert end-to-end. Synthetic data
only; never touches real user records. Available only when `DEMO_MODE=true` and
`FEATURE_DEMO_DRIFT=true`; returns `404` otherwise.

Request body (all fields optional):

```json
{ "user_id": "usr_demo_001", "baseline_days": 21, "drift_days": 6 }
```

Response:

```json
{
  "user_id": "usr_demo_001",
  "days_injected": 27,
  "final_tier": "tier_2",
  "tier_sequence": ["tier_0", "tier_0", "tier_1", "tier_1", "tier_2", "tier_2"],
  "composite_z": 40.0,
  "alert_scheduled": true
}
```

`tier_sequence` covers the injected drift days. `alert_scheduled` is `true` only when a
consenting caregiver mapping existed at injection time.

## `POST /v1/demo/inject-holiday-dip`

Fast-forwards a temporary low-usage dip (holiday/absence) that recovers — the "no false
alarm" demo beat. The dip is treated as missing data, not decline, and never escalates to
Tier 2. It uses `app.synthetic` demo history and `main`'s `DriftDetector`. Synthetic data
only. Available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`; returns `404`
otherwise.

Request body (all fields optional):

```json
{ "user_id": "usr_demo_001", "baseline_days": 21, "dip_days": 4, "recovery_days": 3 }
```

Response:

```json
{
  "user_id": "usr_demo_001",
  "days_injected": 28,
  "final_tier": "tier_0",
  "reached_tier_2": false,
  "tier_sequence": ["tier_0", "tier_0", "tier_0", "tier_0", "tier_0", "tier_0", "tier_0"]
}
```

## `POST /v1/demo/send-tier2-alert`

Schedules a Tier 2 caregiver alert email through the alert publisher, for demo/testing purposes
only. Unlike a real Tier 2 alert, this route does not read from detection state or persisted consent —
it builds a demo alert event from request-supplied values. Available only when `DEMO_MODE=true`
and `FEATURE_DEMO_DRIFT=true`; returns `404` otherwise.

Request body:

```json
{
  "caregiver_email": "caregiver@example.com",
  "user_id": "usr_demo_001",
  "dedup_key": "usr_demo_001:tier_2:demo",
  "display_name": "Mum",
  "duration_weeks": 6,
  "signal_labels": ["Typing rhythm", "Mouse steadiness", "Writing clarity"],
  "dashboard_url": "https://cognitive-fingerprint.local/dashboard/demo"
}
```

Only `caregiver_email` is required; other fields default as shown above. If `dedup_key` is omitted,
the route derives `"{user_id}:tier_2:demo"`.

Response:

```json
{
  "accepted": true,
  "provider": "mailpit",
  "dedup_key": "usr_demo_001:tier_2:demo"
}
```

The response confirms that FastAPI accepted the background task; it does not guarantee provider
delivery. The alert publisher enforces deduplication before sending and records sent/failed state in
the configured alert repository. When `DATABASE_URL` is configured, alert state is stored in
Postgres; otherwise local tests fall back to an in-process repository.

Email content follows the alert copy rules in `cognitive-fingerprint-design-doc.md` §7a: plain-language
signal names, states the duration, includes the non-diagnosis/confound disclaimer in the body, a single
non-alarming call to action, and never uses the words "decline", "dementia", "cognitive", or "impairment".

## Demo Endpoints

Demo endpoints must be unavailable in production mode. They may manipulate synthetic data only and must never touch real user records.

## Versioning And Compatibility

Breaking changes to request or response schemas require:

- `docs/API.md` update
- `docs/SCHEMAS.md` update
- Client update
- Contract tests
- Migration notes if persisted data changes
