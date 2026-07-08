# API Reference

This document is the source of truth for API contracts.

## Conventions

- Versioned API routes live under `/v1`.
- Payloads use JSON.
- Timestamps use ISO 8601 UTC strings.
- Public responses use plain, non-diagnostic language.
- API routes must not accept raw text, raw key sequences, raw mouse coordinates, raw touch coordinates, or raw touch paths.
- The React Native phone clone is local-only for now; the API does not accept mobile `finger`/`touch` feature vectors until a mobile ingestion schema is added.

## Authentication

Implemented approach:

- `POST /v1/ingest/daily-features` requires `Authorization: Bearer <INGESTION_AUTH_SECRET>`.
- `POST /v1/auth/signup` creates a monitored-person account and returns an opaque bearer
  session token.
- `POST /v1/auth/signin` and `POST /v1/auth/login` return a new bearer session token.
- `GET /v1/auth/me` and `POST /v1/auth/signout` require `Authorization: Bearer <session>`.
- Production caregiver invite/revoke routes under `/v1/caregivers/*` require the same
  authenticated user bearer token and derive `user_id` from the session.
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
| `POST` | `/v1/auth/signup` | None | TBD | Create a monitored-person account and bearer session, implemented |
| `POST` | `/v1/auth/signin` | None | TBD | Sign in with email/password and return a bearer session, implemented |
| `POST` | `/v1/auth/login` | None | TBD | Alias of signin for clients that use login wording, implemented |
| `POST` | `/v1/auth/signout` | User bearer token | TBD | Revoke the presented bearer session, implemented |
| `GET` | `/v1/auth/me` | User bearer token | TBD | Return the current account profile, implemented |
| `POST` | `/v1/ingest/daily-features` | Bearer `INGESTION_AUTH_SECRET` | TBD | Upload one daily aggregate feature vector |
| `GET` | `/v1/users/{user_id}/daily-features/latest` | None in M1 | TBD | Return the latest stored daily aggregate vector for in-app readback |
| `GET` | `/v1/users/{user_id}/daily-features` | None in M1 | TBD | Return stored daily aggregate vectors in chronological order for raw history graphs |
| `GET` | `/v1/users/{user_id}/self-status` | None in M1 | TBD | Return the user's own drift tier and any caregiver-sharing disclosure, implemented |
| `GET` | `/v1/users/{user_id}/dashboard` | None in M1 | TBD | Return the shared dashboard model: tier, plain-language status, group chips, overall-steadiness series, implemented |
| `POST` | `/v1/caregivers/invite` | User bearer token | TBD | Mint and email a caregiver magic link for the authenticated user, implemented |
| `POST` | `/v1/caregivers/revoke` | User bearer token | TBD | Soft-revoke caregiver magic links for the authenticated user, implemented |
| `GET` | `/caregiver/{token}` | Magic-link token | TBD | Server-rendered read-only caregiver dashboard, implemented |
| `POST` | `/v1/demo/register-caregiver` | Demo-only | Demo only | Register a user's caregiver mapping and consent, implemented |
| `POST` | `/v1/demo/invite-caregiver` | Demo-only | Demo only | Mint a caregiver magic link, grant consent, and email the link, implemented |
| `POST` | `/v1/demo/revoke-caregiver-access` | Demo-only | Demo only | Soft-revoke a user's caregiver access tokens, implemented |
| `POST` | `/v1/demo/inject-drift` | Demo-only | Demo only | Fast-forward synthetic sustained drift, implemented |
| `POST` | `/v1/demo/inject-holiday-dip` | Demo-only | Demo only | Fast-forward temporary recovered dip, implemented |
| `POST` | `/v1/demo/send-tier2-alert` | Demo-only | Demo only | Send a Tier 2 caregiver alert email for demo/testing |
| `POST` | `/v1/demo/send-weekly-digest` | Demo-only | Demo only | Send the weekly user digest/consent reminder for demo/testing |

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

## `POST /v1/auth/signup`

Creates a monitored-person account and returns an opaque bearer session. Passwords are
stored only as salted PBKDF2-SHA256 hashes. The returned `user_id` is the pseudonymous
identifier clients should use for that user's aggregate feature vectors.

Request:

```json
{
  "email": "user@example.com",
  "password": "correct horse battery staple",
  "display_name": "Mum"
}
```

Response (`201`):

```json
{
  "access_token": "<opaque session token>",
  "token_type": "bearer",
  "expires_at": "2026-08-06T00:00:00Z",
  "user": {
    "user_id": "usr_abc123",
    "email": "user@example.com",
    "display_name": "Mum"
  }
}
```

Duplicate emails return `409`.

## `POST /v1/auth/signin` / `POST /v1/auth/login`

Signs in with email and password. `/login` is an alias for clients that use that wording.

Request:

```json
{
  "email": "user@example.com",
  "password": "correct horse battery staple"
}
```

Response shape matches signup. Invalid credentials return `401` without revealing whether
the email exists.

## `GET /v1/auth/me`

Requires `Authorization: Bearer <session token>`.

Response:

```json
{
  "user_id": "usr_abc123",
  "email": "user@example.com",
  "display_name": "Mum"
}
```

## `POST /v1/auth/signout`

Requires `Authorization: Bearer <session token>`. Revokes the presented session token.

Response:

```json
{ "signed_out": true }
```

## `POST /v1/ingest/daily-features`

Accepts one daily aggregate feature vector. The payload must contain only numeric aggregates and pseudonymous identifiers. The implemented contract is the desktop daily vector in `docs/SCHEMAS.md`; mobile `finger`/`touch` vectors are not accepted yet.

Request schema owner: `docs/SCHEMAS.md#dailyfeaturevector`.

Request headers:

```http
Authorization: Bearer <INGESTION_AUTH_SECRET>
```

Implemented behavior:

- Validate schema and reject raw-content fields.
- Store the daily aggregate in Postgres using typed columns plus JSONB `feature_groups`.
- Upsert on `(user_id, date)` so repeated demo flushes update the same daily row.
- Replay the user's stored history through the shipped `drift-detector-v2` and upsert one
  detection verdict per `(user_id, date)` into `daily_detection_results`
  (`docs/SCHEMAS.md#daily_detection_results-persistence-shape`). Detection is best-effort
  relative to ingestion: the daily vector is already committed, so a detection fault is
  logged and the request still returns `202` without the `tier` field.
- Return accepted status, echoing the ingested day's `tier` when detection succeeded.

Success response (`202`):

```json
{
  "status": "accepted",
  "user_id": "usr_demo_001",
  "date": "2026-07-04",
  "tier": "tier_0"
}
```

## `GET /v1/users/{user_id}/daily-features/latest`

Returns the latest stored daily feature vector for the in-app Electron dashboard
readback. This is a lightweight M1 JSON readback endpoint, not the
`DashboardModel` contract served by `/v1/users/{user_id}/dashboard`.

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

Returns stored daily aggregate vectors for the user in chronological order. This
endpoint is for desktop raw-history mini graphs: the server returns the same
privacy-approved numeric `DailyFeatureVector` shape as the latest readback
endpoint, and the renderer plots feature-by-feature trends client-side. It does
not run detection, compute tiers, or return raw events/text.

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
  ]
}
```

## `GET /v1/users/{user_id}/self-status`

Returns the user's own drift tier and whether a caregiver has been notified, for
the desktop self-view and the Tier 2 desktop notification. It is a user-facing
readback: no raw features, no cross-person score, plain `tier_0` / `tier_1` /
`tier_2` values only.

This reads the latest verdict persisted at ingest time from
`daily_detection_results` (written by `POST /v1/ingest/daily-features` via the
shipped `drift-detector-v2`). For any history ingested before detection
persistence existed, it falls back to recomputing the stream on demand through
the shared `build_dashboard_model` replay helper (`api/app/dashboard/model.py`,
same v2 detector) — the same computation that backs `/dashboard` and the
caregiver page, so every read view reports the same tier. A history still inside
the calibration window reads as `tier_0`.

`caregiver_disclosure.shared` is `true` only once a Tier 2 alert email for the
current episode has actually been sent (consent granted **and** a recorded send);
otherwise `shared` is `false` and `display_name` is `null`. Caregiver-directory
or dedup-store failures degrade to "not shared" rather than failing the readback.

Returns `404` when the user has no stored daily history.

Response:

```json
{
  "user_id": "usr_demo_001",
  "tier": "tier_2",
  "caregiver_disclosure": {
    "shared": true,
    "display_name": "Mum"
  }
}
```

## `GET /v1/users/{user_id}/dashboard`

Returns the shared dashboard model that backs the desktop user dashboard and the
caregiver page (M4). One `DriftDetectorV2` replay over the user's stored daily
vectors — recomputed on demand, no detection-results persistence — produces the
current tier, second-person plain-language status copy, per-group drifting/steady
chips, a per-day overall-steadiness series, and an exploratory monthly trend
proxy over the multisignal groups.

Response schema owner: `docs/SCHEMAS.md#dashboardmodel`.

Semantics:

- `calibrating` is `true` while `usable_day_count < baseline_usable_days`
  (42 in the shipped config); `tier` and `status` are `null` while calibrating so
  a short history never surfaces a bogus tier.
- `overall_steadiness[].composite_z` is `null` for unscored days (the baseline
  calibration window, the whitener-seed day, thin days, and stored days missing
  configured metrics); clients must render gaps, never fake zeros.
- `groups` lists multisignal-eligible groups first, excluded groups (`usage`)
  last; labels are the plain-language `FEATURE_GROUP_LABELS`.
- `monthly_trend_proxy` is not a supervised prediction. It averages the most
  recent month of detector group evidence for multisignal groups such as typing
  rhythm, mouse steadiness, and writing clarity. `usage` remains context and
  common-mode data, not independent change evidence.
- `caregiver_disclosure` reuses the self-status logic: `shared` only after a
  Tier 2 email for the current episode was actually sent.

Returns `404` when the user has no stored daily history.

Response (abridged):

```json
{
  "user_id": "usr_demo_001",
  "calibrating": false,
  "usable_day_count": 116,
  "baseline_usable_days": 42,
  "tier": "tier_2",
  "status": {
    "headline": "A sustained change across a few signals.",
    "detail": "Several patterns have stayed different from your usual baseline for a while. This isn't a diagnosis, but it may be worth a caring conversation."
  },
  "groups": [
    { "key": "keystroke", "label": "Typing rhythm", "drifting": true },
    { "key": "mouse", "label": "Mouse steadiness", "drifting": true },
    { "key": "linguistic", "label": "Writing clarity", "drifting": false },
    { "key": "usage", "label": "Routine shape", "drifting": false }
  ],
  "overall_steadiness": [
    { "date": "2026-03-09", "composite_z": null, "tier": 0 },
    { "date": "2026-04-21", "composite_z": 0.42, "tier": 0 },
    { "date": "2026-07-06", "composite_z": 3.1, "tier": 2 }
  ],
  "monthly_trend_proxy": {
    "label": "Monthly trend proxy",
    "window_start": "2026-06-06",
    "window_end": "2026-07-06",
    "scored_day_count": 24,
    "proxy_z": 1.42,
    "groups": [
      { "key": "keystroke", "label": "Typing rhythm", "mean_z": 1.7, "direction": "above usual" },
      { "key": "mouse", "label": "Mouse steadiness", "mean_z": 1.2, "direction": "above usual" },
      { "key": "linguistic", "label": "Writing clarity", "mean_z": 1.36, "direction": "above usual" }
    ],
    "formula": "monthly_proxy_z = mean(monthly mean group_z for multisignal groups)",
    "interpretation": "A mild shared movement is visible this month; treat it as context for trend review.",
    "usage_note": "Routine shape is used as context/common-mode data, not as independent change evidence."
  },
  "caregiver_disclosure": { "shared": false, "display_name": null }
}
```

## `POST /v1/caregivers/invite`

Production caregiver onboarding route. Requires `Authorization: Bearer <session token>`.
The authenticated user's `user_id` is used; the client cannot write consent for an
arbitrary user. The route mints a hashed-at-rest magic-link token, grants caregiver sharing
consent for that user, and emails the link through the configured provider.

Request (`display_name` is the monitored person's name used in the invite email; the
optional `caregiver_name` is the caregiver's own name, shown as the "viewing as" label on
the shared dashboard):

```json
{
  "caregiver_email": "caregiver@example.com",
  "display_name": "Mum",
  "caregiver_name": "Alex"
}
```

Response:

```json
{
  "accepted": true,
  "user_id": "usr_abc123",
  "expires_at": "2026-08-06T00:00:00Z"
}
```

Unlike the demo route, the raw magic link is not returned in the response; it is delivered
only by email.

## `POST /v1/caregivers/revoke`

Production caregiver access revoke route. Requires `Authorization: Bearer <session token>`.
Soft-revokes all active caregiver access tokens for the authenticated user.

Response:

```json
{
  "user_id": "usr_abc123",
  "revoked": 1
}
```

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
  "dashboard_url": "https://cognitive-fingerprint.work.gd/caregiver/demo"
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
  "dashboard_url": "https://cognitive-fingerprint.work.gd/caregiver/demo"
}
```

Only `caregiver_email` is required; other fields default as shown above. If `dedup_key` is omitted,
the route derives `"{user_id}:tier_2:demo"`.

Response:

```json
{
  "accepted": true,
  "provider": "ses",
  "dedup_key": "usr_demo_001:tier_2:demo"
}
```

The response confirms that FastAPI accepted the background task; it does not guarantee provider
delivery. The alert publisher enforces deduplication before sending and records sent/failed state in
the configured alert repository. When `DATABASE_URL` is configured, alert state is stored in
Postgres; isolated tests can still inject an in-process repository.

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
  "dashboard_url": "https://cognitive-fingerprint.work.gd/caregiver/demo",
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
{ "accepted": true, "provider": "ses" }
```

## `POST /v1/demo/invite-caregiver`

Mints a caregiver magic-link access token, grants caregiver consent, and emails the link.
Demo/test-only: production onboarding must carry real user authentication. Available only
when `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`; returns `404` otherwise.

The raw token appears only in the returned link and the email; the store keeps only its
SHA-256 hash. The link's lifetime is `CAREGIVER_TOKEN_TTL_DAYS` (default 30; `0` = no expiry).
The invite also sets the caregiver mapping's `dashboard_url` to the magic link, so the Tier 2
alert email's "view dashboard" button points at the same read-only view.

Request body (only `caregiver_email` is required; the optional `caregiver_name` is the
caregiver's own name, shown as the "viewing as" label on the shared dashboard):

```json
{
  "user_id": "usr_demo_001",
  "caregiver_email": "caregiver@example.com",
  "display_name": "Mum",
  "caregiver_name": "Alex"
}
```

Response (the link is returned for demo verification; in production it is delivered only by email):

```json
{
  "user_id": "usr_demo_001",
  "magic_link_url": "https://cognitive-fingerprint.work.gd/caregiver/<token>",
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
plain labels, and a recent-weeks trend. It renders from the same shared dashboard model as
`/v1/users/{user_id}/dashboard` (one drift-detector-v2 replay over stored daily vectors), so
the user and caregiver provably see the same computation; it exposes **no** raw statistics
and no cross-person score.

Unknown, expired, and revoked tokens all return the same calm "this link isn't active" HTML
with status `404` — the response never reveals whether a token ever existed. A valid token
for a user with no history yet — or a history still inside the calibration window — renders
a gentle "no patterns to show yet" state with no tier or drift language.

## Demo Endpoints

Demo endpoints must be unavailable in production mode. They may manipulate synthetic data only and must never touch real user records.

## Versioning And Compatibility

Breaking changes to request or response schemas require:

- `docs/API.md` update
- `docs/SCHEMAS.md` update
- Client update
- Contract tests
- Migration notes if persisted data changes
