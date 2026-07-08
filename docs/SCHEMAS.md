# Schema Reference

This document is the source of truth for public API models, persistence shapes, and event payloads.

## Machine Values

### Alert Tier

| Value    | Meaning                                   | User-facing action         |
| -------- | ----------------------------------------- | -------------------------- |
| `tier_0` | Mild or early drift, internal accumulator | No family alert            |
| `tier_1` | Moderate sustained drift                  | Soft digest/self-view line |
| `tier_2` | Strong sustained multi-signal drift       | Opt-in caregiver alert     |

### Feature Groups

| Value        | Plain-language label |
| ------------ | -------------------- |
| `keystroke`  | Typing rhythm        |
| `linguistic` | Writing clarity      |
| `mouse`      | Mouse steadiness     |
| `usage`      | Routine shape        |
| `composite`  | Overall steadiness   |

Mobile clone note: `mobile/` currently uses local-only `finger` and `touch`
groups for the phone dashboard. Those groups are not part of the public API
contract until this document and `docs/API.md` define a mobile ingestion schema.

## DailyFeatureVector

Uploaded by the desktop app to the API. Must contain aggregate numeric values only.
Desktop capture populates `keystroke`, `mouse`, and `usage` (M1) plus
`linguistic` (M6 on-device text buffer): the first 5 metrics of the canonical
6-metric block below, computed from classic NLP only. `semantic_coherence_global`
needs an embedding model and remains deferred, so desktop payloads omit it. The
`linguistic` group is omitted entirely on days with no captured words — absence
means "no writing signal", not decline. Days with typed text emit exactly the
metric names below.

```json
{
  "user_id": "usr_demo_001",
  "device_id": "dev_11111111-2222-4333-8444-555555555555",
  "date": "2026-07-04",
  "schema_version": "2026-07-04",
  "feature_groups": {
    "keystroke": {
      "flight_time_median_ms": 120.0,
      "flight_time_iqr_ms": 40.0,
      "hold_time_median_ms": 80.0,
      "hold_time_iqr_ms": 20.0,
      "typing_speed_keys_per_min": 180.0,
      "backspace_rate_per_100_keys": 4.5,
      "pause_rate_per_100_keys": 3.0
    },
    "linguistic": {
      "idea_density_per_10_words": 5.1,
      "mattr": 0.71,
      "pronoun_noun_ratio": 0.36,
      "mean_sentence_length_words": 14.8,
      "self_correction_rate_per_100_words": 2.1,
      "semantic_coherence_global": 0.81
    },
    "mouse": {
      "movement_speed_mean": 420.0,
      "movement_speed_variability": 110.0,
      "path_efficiency": 0.74,
      "pause_count": 22,
      "pause_duration_mean_ms": 850.0,
      "click_rate_per_min": 3.2,
      "movement_count": 480
    },
    "usage": {
      "active_minutes": 96.0,
      "session_count": 4,
      "session_length_mean_minutes": 24.0,
      "routine_variability": 0.18
    }
  },
  "quality": {
    "usable_day": true,
    "session_count": 4,
    "source": "captured_local"
  }
}
```

Field-semantics notes:

- `mouse.movement_count` is the count of discrete mouse movement **episodes** (a
  bout of motion bounded by a rest longer than the movement-episode gap, a short
  threshold separate from and much shorter than the mouse pause threshold), not
  the number of raw hardware move samples. A single continuous sweep is one
  movement regardless of its pixel length or the hook's sampling rate.
- `mouse.movement_speed_variability` is the **standard deviation** of per-sample
  movement speed (same `px/s` unit as `movement_speed_mean`), not the variance,
  so it is directly interpretable on the same scale as the mean.

Prohibited fields:

- `text`
- `raw_text`
- `keys`
- `key_sequence`
- `mouse_coordinates`
- `window_title`
- `document_name`

The API rejects those keys anywhere in the submitted JSON object.

### M1 Desktop Day-State Shape

The Electron app persists closed-session numeric summaries under
`userData/day-state/<local-date>.json` before uploading a daily vector. The local
date is the session close date; if a session spans local midnight, M1 attributes
that session to the date it closes.

Day-state records are local-only rollup inputs. They contain aggregate counts,
per-session summary statistics, and sorted key-agnostic interval/speed samples
needed to pool daily medians and IQRs. They must not contain typed text,
keycodes, key sequences, buttons, raw mouse coordinates, window titles, or
document names.

### M1 Persistence Shape

The `daily_feature_vectors` table is created on API startup with SQLAlchemy
metadata during M1. It uses a unique `(user_id, date)` constraint so repeated
uploads update the same daily row.

Typed columns:

- `user_id`
- `device_id`
- `date`
- `schema_version`
- `usable_day`
- `session_count`
- `source`
- `created_at`
- `updated_at`

JSONB columns:

- `feature_groups`

### DailyFeatureReadback

Returned by `GET /v1/users/{user_id}/daily-features/latest` for the Electron
in-app dashboard.

```json
{
  "user_id": "usr_demo_001",
  "daily_feature": {
    "user_id": "usr_demo_001",
    "device_id": "dev_demo_001",
    "date": "2026-07-04",
    "schema_version": "2026-07-04",
    "feature_groups": {},
    "quality": {
      "usable_day": true,
      "session_count": 4,
      "source": "demo_data"
    }
  }
}
```

### DailyFeatureHistoryReadback

Returned by `GET /v1/users/{user_id}/daily-features` for the Electron History
view. The rows are ordered by `date` ascending and use the same aggregate-only
`DailyFeatureVector` shape as the latest readback. An empty `daily_features`
list means no vectors are stored yet.

```json
{
  "user_id": "usr_demo_001",
  "daily_features": [
    {
      "user_id": "usr_demo_001",
      "device_id": "dev_demo_001",
      "date": "2026-07-04",
      "schema_version": "2026-07-04",
      "feature_groups": {},
      "quality": {
        "usable_day": true,
        "session_count": 4,
        "source": "demo_data"
      }
    }
  ]
}
```

## BaselineStats

Persistence model for personal-baseline detection. The baseline is built from
**21 usable days (hard minimum 14)**. The MVP creates a baseline once 14 usable
days exist and uses up to the first 21 usable days as the target baseline window.
`baseline_start` and `baseline_end` are calendar dates spanning that window, so
the elapsed calendar range can be wider than the usable-day total because
unused/low-usage days do not count toward the baseline.

```json
{
  "user_id": "usr_demo_001",
  "schema_version": "2026-07-04",
  "baseline_start": "2026-05-01",
  "baseline_end": "2026-05-28",
  "usable_days": 21,
  "feature_means": {},
  "feature_standard_deviations": {},
  "covariance_matrix_ref": "baseline_covariance_usr_demo_001_v1",
  "cusum_state": {},
  "updated_at": "2026-07-04T00:00:00Z"
}
```

## DetectionResult

```json
{
  "user_id": "usr_demo_001",
  "date": "2026-07-04",
  "composite_deviation": 2.3,
  "alert_tier": "tier_1",
  "drifting_feature_groups": ["keystroke", "linguistic"],
  "recovered_confound": false,
  "plain_language_summary": "A few patterns have shifted from the usual baseline and are being watched."
}
```

Unusable or very low-usage days return `tier_0`, set `recovered_confound` to
`true`, and do not increase sustained-drift counters.

### daily_detection_results Persistence Shape

Detection verdicts are persisted at ingest time. On every accepted daily vector,
the API replays the user's stored history through the shipped `drift-detector-v2`
and upserts one row per `(user_id, date)` into `daily_detection_results` (created
on API startup with SQLAlchemy metadata, unique `(user_id, date)`). The table
holds only derived, non-diagnostic aggregates — never raw features or text — so it
stays within the cloud privacy boundary in `docs/DATA_GOVERNANCE.md`. It backs the
self-status readback and the (planned) dashboard timeline.

Typed columns:

- `user_id`
- `date`
- `detector_name` (e.g. `drift-detector-v2`)
- `config_hash` (content hash of the frozen `detection.yaml`)
- `tier` (integer `0` / `1` / `2`)
- `composite_z`
- `open_episode_id` (nullable; the sustained-episode anchor for alert dedup)
- `recovery_reset`
- `computed_at`

JSON columns (JSONB on Postgres):

- `drifting_feature_groups` (list of plain group names)
- `feature_group_drift_status` (group name → drifting bool)
- `per_feature_cusum_levels` (group name → CUSUM level)

## CaregiverMapping

Persistence model resolving a pseudonymous user to the caregiver who may receive Tier 2
alerts. `consent` gates real delivery: a Tier 2 alert is never sent unless the monitored
person has opted in. `display_name` is the plain, caregiver-facing name of the monitored
person used in email copy (e.g. "Mum"), not a raw account identifier. `caregiver_name` is
the caregiver's own name, shown as the "viewing as" label on the shared dashboard; it may be
empty, in which case the view falls back to a friendly form of the caregiver email's local
part.

```json
{
  "user_id": "usr_demo_001",
  "caregiver_email": "caregiver@example.com",
  "display_name": "Mum",
  "consent": true,
  "dashboard_url": "https://cognitive-fingerprint.local/dashboard/demo",
  "caregiver_name": "Alex",
  "created_at": "2026-07-06T00:00:00Z",
  "updated_at": "2026-07-06T00:00:00Z"
}
```

## CaregiverAccessToken

Persistence model for a caregiver magic-link grant. Only the token hash is stored; the raw
token lives solely in the emailed link. `expires_at` bounds the link's lifetime
(`CAREGIVER_TOKEN_TTL_DAYS`; `null` when TTL is disabled) and `revoked_at` supports
soft-revoke so the monitored person can end access while access history stays auditable. A
token grants read-only access to `GET /caregiver/{token}`; unknown, expired, and revoked
tokens are indistinguishable to the caller.

```json
{
  "token_hash": "<sha256 hex of the raw token>",
  "user_id": "usr_demo_001",
  "created_at": "2026-07-07T00:00:00Z",
  "expires_at": "2026-08-06T00:00:00Z",
  "revoked_at": null
}
```

## AppUser

Persistence model for monitored-person signup/signin accounts. The API stores only the
normalized email, display name, pseudonymous `user_id`, and a salted password hash. Raw
passwords and bearer session tokens are never stored.

```json
{
  "user_id": "usr_abc123",
  "email": "user@example.com",
  "display_name": "Mum",
  "password_hash": "pbkdf2_sha256$210000$...",
  "created_at": "2026-07-07T00:00:00Z"
}
```

## AuthSession

Persistence model for user bearer sessions created by signup/signin. Only the SHA-256 hash
of the raw bearer token is stored. `revoked_at` is set by signout.

```json
{
  "token_hash": "<sha256 hex of the raw bearer token>",
  "user_id": "usr_abc123",
  "created_at": "2026-07-07T00:00:00Z",
  "expires_at": "2026-08-06T00:00:00Z",
  "revoked_at": null
}
```

## AlertEvent

```json
{
  "alert_id": "alt_123",
  "user_id": "usr_demo_001",
  "tier": "tier_2",
  "created_at": "2026-07-04T00:00:00Z",
  "dedup_key": "usr_demo_001:tier_2:2026-07-02",
  "delivery_status": "pending",
  "message_category": "worth_checking"
}
```

Detection-triggered Tier 2 alerts use a per-episode `dedup_key` of the form
`{user_id}:tier_2:{episode_start_date}`, anchored to the first day of the current
sustained-drift run. The key stays constant while one episode persists (so a caregiver
gets a single email, not one per day) and changes for a genuinely new episode after the
drift recovers and the sustained counter resets. The demo `send-tier2-alert` route instead
derives `{user_id}:tier_2:demo` when no explicit key is supplied.

Alert copy must avoid diagnostic wording.

## WeeklyDigestEmail

Email-only payload for the recurring monitored-person consent reminder. It is not persisted
as a separate schema in M5; delivery uses the configured email provider and any operational
send state belongs in logs/provider records.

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

The email content must remind the monitored person that monitoring is active and whether
caregiver dashboard sharing is active. It may include a single Tier 1 soft line, but must
not include raw statistics, raw feature names, or diagnostic/alarm language.

## DashboardModel

Status: **implemented** (M4). Returned by `GET /v1/users/{user_id}/dashboard`
(see `docs/API.md`); source of truth is `api/app/dashboard/model.py`. Supersedes
the previously planned `DashboardSummary` sketch — the shipped model carries no
invented 0-100 display scores, only the detector's own composite, per-group
booleans, and an exploratory monthly proxy derived from detector group evidence.

One shared drift-detector-v2 replay over the user's stored daily vectors backs
the desktop user dashboard and the server-rendered caregiver page, so both
audiences provably see the same computation.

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
  "overall_steadiness": [{ "date": "2026-07-06", "composite_z": 3.1, "tier": 2 }],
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

Field notes:

- `calibrating` is `true` while `usable_day_count < baseline_usable_days`; then
  `tier` and `status` are `null` and no drift is surfaced.
- `overall_steadiness` has one point per stored day, in date order.
  `composite_z` is `null` for unscored days (calibration window, whitener-seed
  day, thin days, and stored days missing configured metrics); render nulls as
  gaps or low-confidence data, never as decline and never as fake zeros.
- `groups` lists multisignal-eligible groups first and excluded groups
  (`usage`, the common-mode-rejection channel) last; UIs render excluded groups
  muted. Labels are the plain-language set: `Typing rhythm`, `Mouse steadiness`,
  `Writing clarity`, `Routine shape`.
- `monthly_trend_proxy` is an exploratory, non-diagnostic summary of the most
  recent month of direction-corrected detector group evidence. It includes only
  multisignal groups; `usage` is documented as context/common-mode data and must
  not be interpreted as independent change evidence.
- `status` copy is second-person and non-diagnostic; the caregiver page renders
  the third-person variant of the same tier copy.
- `caregiver_disclosure` follows the self-status rules (`shared` only after a
  Tier 2 email for the current episode was actually sent).
- The model must not include raw keystrokes, key sequences, raw coordinates,
  typed text, or private window/document metadata.

## Migration Notes

When changing schema versions:

- Add migration notes here.
- Update `docs/API.md`.
- Update client-side types and validators.
- Add compatibility tests for old and new payloads when needed.

## Drift Tests

Future tests should cover:

- Ingestion rejects prohibited raw fields.
- Daily feature payload validates required fields.
- Detection tier machine values match this document.
- Dashboard response uses plain-language labels.
- Alert events include dedup keys.
