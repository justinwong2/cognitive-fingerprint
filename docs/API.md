# API Reference

This document is the source of truth for API contracts. Product endpoints are planned until their implementation slices land.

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
| `GET` | `/v1/users/{user_id}/dashboard` | User/caregiver auth TBD | TBD | Return dashboard trend and current tier state |
| `POST` | `/v1/demo/inject-drift` | Demo-only | Local/demo only | Fast-forward synthetic sustained drift |
| `POST` | `/v1/demo/inject-holiday-dip` | Demo-only | Local/demo only | Fast-forward temporary recovered dip |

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
- Return accepted status. Detection and tier summaries are out of M1 scope.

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

## `GET /v1/users/{user_id}/dashboard`

Returns the self/caregiver dashboard summary.

Response schema owner: `docs/SCHEMAS.md#dashboardsummary`.

Expected behavior:

- Return overall steadiness trend.
- Return plain-language feature group trends.
- Return current alert tier and non-alarming copy.
- Hide technical statistics unless a developer/debug mode explicitly allows them.

## Demo Endpoints

Demo endpoints must be unavailable in production mode. They may manipulate synthetic data only and must never touch real user records.

## Versioning And Compatibility

Breaking changes to request or response schemas require:

- `docs/API.md` update
- `docs/SCHEMAS.md` update
- Client update
- Contract tests
- Migration notes if persisted data changes
