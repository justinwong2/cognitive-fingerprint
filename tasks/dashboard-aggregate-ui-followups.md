# Dashboard UI follow-ups (post-merge of `dashboard-aggregate-ui`)

Issues found while reviewing and merging the `dashboard-aggregate-ui` branch (merged 2026-07-07 via `merge/dashboard-aggregate-ui`). None of these were fixed during the merge — the merge only reconciled the two sides. Review and fix each one deliberately.

## Product / design decisions needed

### 1. Raw field names vs the plain-language-labels invariant
The new UI shows raw statistical field names (`flight_time_median_ms`, `movement_speed_variability`, …) in the default user-facing Dashboard view, and its tests were flipped to assert raw names instead of plain-language labels. This conflicts with the repo invariant ("Use plain-language UI labels such as 'typing rhythm' … instead of raw statistical names") and the M4 milestone in the design doc. The branch's stated rationale (don't invent unsupported 0–100 scores) is reasonable, but plain-language *group labels* don't require invented scores — both can be satisfied.
**Decide:** restore plain-language labels/groupings on the Dashboard and History views, keeping raw names only in Developer data. Update `desktop/tests/dashboardRendering.test.ts` accordingly.

### 2. No drift-tier / self-status display — DONE (2026-07-08)
The UI never surfaced the user's tier state ("calibrating" / steady / watching), which M4 requires ("tier state surfaced in non-alarming copy; calibrating state designed"). Ironically the merged client already shipped `fetchSelfStatus()` (`desktop/src/sync/dailyFeatureClient.ts`) hitting `GET /v1/users/{id}/self-status` — it just wasn't called from the renderer.
**Resolved:** the dashboard's `renderDetectionOverview` now surfaces the real tier (non-alarming per-tier copy), the day-by-day trajectory, drifting-group chips, and the caregiver-sharing disclosure — driven by `GET /self-status` + `GET /detection/trajectory`. It also carries the user-initiated "Notify my caregiver" action (`POST /tier2-alert/send`). This replaced the browser-computed steadiness approximation. Partly addresses #1 (the overview now uses plain-language labels; the "Stored daily vector" + History views intentionally keep raw field names as developer surfaces) and supersedes the fake steadiness score noted in #4.

### 3. Detection-rules view exposes engineering internals
The "Detection rules" view shows CUSUM thresholds (h_feature 85, h_composite 250, allowance k, covariance shrinkage) to end users. Useful for the team/demo, arguably too much for the monitored user.
**Decide:** keep as-is for the hackathon demo, move behind Developer data, or reword in plain language. Also note the view is a *hardcoded mirror* of `api/config/detection.yaml` — it will silently drift when the YAML changes.

### 4. `docs/SCHEMAS.md` now documents invented 0–100 scores
The branch added `typing_rhythm_score` / `mouse_steadiness_score` / `routine_shape_score` (0–100) to the planned `GET /v1/users/{id}/dashboard` response example — in tension with its own guardrail ("do not invent 0-100 marks or derived display scores without a documented basis"). Nothing consumes them yet.
**Decide:** either define a documented basis for these scores before the dashboard endpoint is built, or remove them from the schema example.

## Wiring / correctness

### 5. Readback is hardcoded to the demo user
`DEMO_USER_ID = "usr_demo_001"` in `desktop/src/sync/dailyFeatureClient.ts` is the only user the app ever reads back (`daily-features/latest`, `self-status`). There is no real user identity; the "user-facing dashboard" always shows the demo user's data.
**Fix:** thread a configured/generated user id (the same one used for ingestion uploads) through the client instead of the demo constant.

### 6. History view is entirely synthetic and hardcoded
`HISTORY_VECTORS` in `desktop/src/renderer/app.ts` is a baked-in 12-day array (user `usr_local_history_001`, dates 2026-06-24 → 07-05). It is labelled as sample data, but there is no path to real longitudinal history.
**Fix (M4):** replace with real data — either locally persisted daily vectors from `dayStore`, or the planned dashboard endpoint once it exists. The month-by-month trend view with today's live point appended (design doc M4) is still unbuilt.

## Cleanups (small)

### 7. Dead `uploadToday` IPC path
The `DAILY_FEATURE_CHANNELS.uploadToday` handler is registered in main, but the preload maps `uploadTodayDailyFeature()` to the `flushNow` channel, and the renderer never calls it. Remove the handler + bridge method (or wire them consistently).

### 8. Redundant live-stats double path + interval leak
`bindLiveStatsPanel` in `app.ts` both polls `fetchCurrentLiveStats()` every 1 s **and** subscribes to `onLiveStatsUpdate` push events. The `setInterval` is never cleared. Pick one path (push, with an initial fetch) and clear the interval on teardown.

### 9. Consent screen styling vs the new design system
Main's consent-gate CSS was appended to the friend's rewritten stylesheet during the merge (zero class collisions, and its responsive rules were re-wrapped in their own `@media (max-width: 860px)` block). It renders correctly but was designed against the old visual style — give it a polish pass against the new tokens/dark theme. The main-branch logo lockup (`brand-lockup` + `assets/logo.png`) was dropped from the dashboard header during the merge; re-add it to the new hero if wanted.

### 10. `quality.source` rename
The branch renamed the desktop canned vector's `quality.source` from `"synthetic_demo"` → `"demo_data"` (kept in the merge, incl. the `docs/SCHEMAS.md` example). The API-side seed script still uses its own `"synthetic_demo"` tag (`api/app/synthetic/seed_demo.py`) — that's a different producer and intentionally unchanged, but confirm nothing downstream filters on the desktop value.
