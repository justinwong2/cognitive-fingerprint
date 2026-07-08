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
| `GET` | `/v1/users/{user_id}/daily-features` | None in M1 | TBD | Return stored daily aggregate vectors in chronological order for desktop history |
| `GET` | `/v1/users/{user_id}/self-status` | None in M1 | TBD | Return the user's own drift tier, caregiver-sharing disclosure, and whether a Tier 2 alert is available to send, implemented |
| `GET` | `/v1/users/{user_id}/detection/trajectory` | None in M1 | TBD | Return the persisted day-by-day drift trajectory (tier, composite z, drifting groups), implemented |
| `POST` | `/v1/users/{user_id}/tier2-alert/send` | None in M1 | TBD | User-initiated send of the Tier 2 caregiver alert email for the current sustained change, implemented |
| `GET` | `/v1/users/{user_id}/dashboard` | User/caregiver auth TBD | TBD | Return dashboard trend and current tier state, planned (not yet implemented) |
| `GET` | `/caregiver/{token}` | Magic-link token | TBD | Server-rendered read-only caregiver dashboard, implemented |
| `POST` | `/v1/demo/register-caregiver` | Demo-only | Local/demo only | Register a user's caregiver mapping and consent, implemented |
| `POST` | `/v1/demo/invite-caregiver` | Demo-only | Local/demo only | Mint a caregiver magic link, grant consent, and email the link, implemented |
| `POST` | `/v1/demo/revoke-caregiver-access` | Demo-only | Local/demo only | Soft-revoke a user's caregiver access tokens, implemented |
| `POST` | `/v1/demo/inject-drift` | Demo-only | Local/demo only | Fast-forward synthetic sustained drift, implemented |
| `POST` | `/v1/demo/inject-holiday-dip` | Demo-only | Local/demo only | Fast-forward temporary recovered dip, implemented |
| `POST` | `/v1/demo/send-tier2-alert` | Demo-only | Local/demo only | Send a Tier 2 caregiver alert email for demo/testing |
| `POST` | `/v1/demo/send-weekly-digest` | Demo-only | Local/demo only | Send the weekly user digest/consent reminder for demo/testing |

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

## `GET /v1/users/{user_id}/daily-features`

Returns the user's stored daily feature vectors in chronological order for the
desktop History view. This endpoint exposes the same aggregate-only
`DailyFeatureVector` shape as the latest readback endpoint; it does not return
raw events, text, key sequences, or mouse coordinates.

Returns `404` when the user has no stored daily history.

Response:

```json
{
  "user_id": "usr_demo_001",
  "daily_features": [
    {
      "user_id": "usr_demo_001",
      "device_id": "dev_11111111-2222-4333-8444-555555555555",
      "date": "2026-07-04",
      "schema_version": "2026-07-04",
      "feature_groups": {
        "keystroke": {
          "typing_speed_keys_per_min": 180.0
        }
      },
      "quality": {
        "usable_day": true,
        "session_count": 4,
        "source": "captured_local"
      }
    }
  ]
}
```

## `GET /v1/users/{user_id}/self-status`

Returns the user's own drift tier and whether a caregiver has been notified, for
the desktop self-view and the Tier 2 desktop notification. It is a user-facing
readback: no raw features, no cross-person score, plain `tier_0` / `tier_1` /
`tier_2` values only.

Reads the latest persisted detection result (written on ingest by the trajectory
recompute; see `POST /v1/ingest/daily-features`), so the self-view and the Tier 2
desktop notification share one durable source of truth without replaying the
stream on every poll.

`caregiver_disclosure.shared` is `true` only once a Tier 2 alert email for the
current episode has actually been sent (consent granted **and** a recorded send);
otherwise `shared` is `false` and `display_name` is `null`. `alert_available` is
`true` only for a Tier 2 result with a consenting caregiver where no email for the
current episode has been sent or queued — the desktop dashboard surfaces the
user-initiated "notify my caregiver" action exactly then (a prior failed send may
be retried). Caregiver-directory or dedup-store failures degrade to "not shared"
and "not available" rather than failing the readback.

Returns `404` when the user has no stored detection history.

Response:

```json
{
  "user_id": "usr_demo_001",
  "tier": "tier_2",
  "caregiver_disclosure": {
    "shared": false,
    "display_name": null
  },
  "alert_available": true
}
```

## `GET /v1/users/{user_id}/detection/trajectory`

Returns the persisted day-by-day drift trajectory — one point per stored daily
vector, in date order. Each point carries only detector outputs: the personal
`tier`, the standardized overall evidence `composite_z` (higher = further from the
person's usual range; benign improvement stays at/near zero), and the plain
`drifting_feature_groups` names. No raw features are returned.

Populated by the ingest-time recompute. Returns `404` when the user has no stored
detection history.

Response:

```json
{
  "user_id": "usr_demo_001",
  "detector": "drift-detector-v2",
  "points": [
    { "date": "2026-06-01", "tier": "tier_0", "composite_z": 0.2, "drifting_feature_groups": [] },
    {
      "date": "2026-07-06",
      "tier": "tier_2",
      "composite_z": 3.1,
      "drifting_feature_groups": ["keystroke", "mouse", "linguistic"]
    }
  ]
}
```

## `POST /v1/users/{user_id}/tier2-alert/send`

User-initiated send of the Tier 2 caregiver alert email for the current sustained
change. Detection never sends this automatically; the monitored person triggers it
from the dashboard. Sends only when the latest persisted result is Tier 2 **and** a
consenting caregiver is registered. Delivery goes through the same publisher seam
and per-episode dedup as elsewhere, so pressing the button twice for one episode
still results in a single email.

Returns `404` when the user has no stored detection history. Otherwise returns
`200` with one of:

- `sent` — the caregiver email was delivered.
- `duplicate` — an email for this episode was already sent; nothing re-sent.
- `unavailable` — no sustained Tier 2 change, or no consenting caregiver.
- `failed` — delivery failed; the send may be retried.

Response:

```json
{ "status": "sent", "detail": "Your caregiver has been notified." }
```

## `GET /v1/users/{user_id}/dashboard`

Returns the self/caregiver dashboard summary.

Response schema owner: `docs/SCHEMAS.md#dashboardsummary`.

Status: **planned, not yet implemented.** The route is not registered in
`api/app/main.py`. Per-day detection results are now persisted (the
`detection_results` table, exposed via `GET /v1/users/{user_id}/detection/trajectory`),
so the backing store this endpoint needs exists; implementing it remains a matter
of defining the `DashboardSummary` schema and route with tests.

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

## `POST /v1/demo/send-weekly-digest`

Schedules the weekly user digest email for demo/testing purposes only. This is the
anti-covert consent reminder: it is sent to the monitored person, states that monitoring
is on, reminds them whether caregiver dashboard sharing is active, and links back to the
dashboard. Available only when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`; returns
`404` otherwise.

Request body:

```json
{
  "user_email": "user@example.com",
  "user_id": "usr_demo_001",
  "display_name": "Mum",
  "dashboard_url": "https://cognitive-fingerprint.local/dashboard/demo",
  "tier": "tier_0",
  "duration_weeks": 1,
  "signal_labels": ["Overall steadiness"],
  "caregiver_display_name": "Alex"
}
```

Only `user_email` is required; other fields default as shown above. `tier` may be `tier_0`
or `tier_1`. Tier 1 adds a single soft line to the digest and still avoids diagnostic or
alarm language. The response confirms FastAPI accepted the background task:

```json
{ "accepted": true, "provider": "mailpit" }
```

## `POST /v1/demo/invite-caregiver`

Mints a caregiver magic-link access token, grants caregiver consent, and emails the link.
Demo/test-only: production onboarding must carry real user authentication. Available only
when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`; returns `404` otherwise.

The raw token appears only in the returned link and the email; the store keeps only its
SHA-256 hash. The link's lifetime is `CAREGIVER_TOKEN_TTL_DAYS` (default 30; `0` = no expiry).
The invite also sets the caregiver mapping's `dashboard_url` to the magic link, so the Tier 2
alert email's "view dashboard" button points at the same read-only view.

Request body (only `caregiver_email` is required):

```json
{
  "user_id": "usr_demo_001",
  "caregiver_email": "caregiver@example.com",
  "display_name": "Mum"
}
```

Response (the link is returned for local demos; in production it is delivered only by email):

```json
{
  "user_id": "usr_demo_001",
  "magic_link_url": "http://localhost:8000/caregiver/<token>",
  "accepted": true
}
```

## `POST /v1/demo/revoke-caregiver-access`

Soft-revokes all of a user's caregiver access tokens (sets `revoked_at`). After revoke, the
magic link returns the calm "link isn't active" page. Demo-gated as above.

```json
{ "user_id": "usr_demo_001" }
```

Response: `{ "user_id": "usr_demo_001", "revoked": 1 }`.

## `GET /caregiver/{token}`

Server-rendered, read-only caregiver dashboard behind a magic-link token — the token is the
caregiver's only credential. Renders a plain-language, third-person view: an overall
steadiness headline, the current tier's framing, any drifting signal groups by their
plain labels, and a recent-weeks trend. It recomputes from stored daily vectors (same path
as `self-status`); it exposes **no** raw statistics and no cross-person score.

Unknown, expired, and revoked tokens all return the same calm "this link isn't active" HTML
with status `404` — the response never reveals whether a token ever existed. A valid token
for a user with no history yet renders a gentle "no patterns to show yet" state.

## Demo Endpoints

Demo endpoints must be unavailable in production mode. They may manipulate synthetic data only and must never touch real user records.

## Versioning And Compatibility

Breaking changes to request or response schemas require:

- `docs/API.md` update
- `docs/SCHEMAS.md` update
- Client update
- Contract tests
- Migration notes if persisted data changes
