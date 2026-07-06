# API Reference

This document is the source of truth for API contracts.

## Conventions

- Versioned API routes live under `/v1`.
- Payloads use JSON.
- Timestamps use ISO 8601 UTC strings.
- Public responses use plain, non-diagnostic language.
- API routes must not accept raw text, raw key sequences, or raw mouse coordinates.

## Authentication

Authentication is TBD. Planned hackathon approach:

- Temporary ingestion auth for desktop upload.
- User/caregiver auth for dashboard views before real deployment.
- Demo endpoints available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`.

Document final auth headers and scopes here when implemented.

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
| `POST` | `/v1/ingest/daily-features` | Device auth TBD | TBD | Upload one daily aggregate feature vector, implemented |
| `GET` | `/v1/users/{user_id}/dashboard` | User/caregiver auth TBD | TBD | Return dashboard trend and current tier state, implemented |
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

Behavior:

- Validate schema and reject raw-content fields.
- Store the daily aggregate.
- Run personal-baseline drift detection synchronously for the MVP.
- Return accepted status and current tier summary.
- Treat unusable or very low-usage days as missing data, not a concerning shift.
- Build a personal baseline after 14 usable days, with 21 usable days as the target baseline window.
- When the result is Tier 2 and the user has a caregiver mapping with `consent = true`,
  schedule a caregiver alert email through the alert publisher (in-process
  `BackgroundTasks`, behind the `publish_alert` seam). The publisher enforces
  dedup/cooldown, so a single sustained episode yields one email, not one per day.
  If no caregiver mapping exists or consent has not been given, no email is sent.

Response:

```json
{
  "accepted": true,
  "detection": {
    "user_id": "usr_demo_001",
    "date": "2026-07-04",
    "composite_deviation": 2.3,
    "alert_tier": "tier_1",
    "drifting_feature_groups": ["keystroke", "linguistic"],
    "recovered_confound": false,
    "plain_language_summary": "A few patterns have shifted from the usual baseline and are being watched."
  }
}
```

## `GET /v1/users/{user_id}/dashboard`

Returns the self/caregiver dashboard summary.

Response schema owner: `docs/SCHEMAS.md#dashboardsummary`.

Behavior:

- Return overall steadiness trend.
- Return plain-language feature group trends.
- Return current alert tier and non-alarming copy.
- Hide technical statistics unless a developer/debug mode explicitly allows them.

The current implementation returns the last 30 detection trend points for the requested pseudonymous user id.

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

Fast-forwards synthetic sustained multi-signal drift for the requested demo user, driving the
same detection pipeline as real ingestion until it reaches Tier 2. Applies the same Tier 2
auto-trigger, so a caregiver registered via `/v1/demo/register-caregiver` (with consent)
receives the alert end-to-end. Synthetic data only; never touches real user records. Available
only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`; returns `404` otherwise.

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
  "composite_deviation": 40.0,
  "alert_scheduled": true
}
```

`tier_sequence` covers the injected drift days. `alert_scheduled` is `true` only when a
consenting caregiver mapping existed at injection time.

## `POST /v1/demo/inject-holiday-dip`

Fast-forwards a temporary low-usage dip (holiday/absence) that recovers — the "no false
alarm" demo beat. The dip is treated as missing data, not decline, and never escalates to
Tier 2. Synthetic data only. Available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`;
returns `404` otherwise.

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
