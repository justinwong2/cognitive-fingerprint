# Plan — Milestone 4: Dashboard (one view, two audiences)

Status: Draft (decisions locked via grilling session 2026-07-07)
Date: 2026-07-07
Owner: justinwong2
Source: `cognitive-fingerprint-design-doc.md` §16 (M4), §8, §10, §11, §13; existing
`api/app/routes/caregiver.py`, `api/app/routes/self_status.py`, `api/app/notifications/renderer.py`
(`FEATURE_GROUP_LABELS`), `api/config/detection.yaml`; grilling session 2026-07-07.

## 1. Goal

Replace the desktop dashboard's hardcoded sample graphs with the user's real stored history,
surfaced as plain-language trends, computed by the **shipped v2 detector** through a single
shared code path that also backs the caregiver view — so the user and caregiver dashboards are
provably the same (design-doc §11 invariant). No detection-results persistence: detection is
re-run on demand over stored daily vectors (milliseconds for ~120 days), the same pattern
`self_status.py` and `caregiver.py` already use.

## 2. Locked decisions (grilling session 2026-07-07)

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Where plain-language + trend is computed | **Server-side, shared JSON contract.** Build the planned `GET /v1/users/{id}/dashboard` returning a computed dashboard model; desktop renders it, caregiver page re-renders from the same model. | The caregiver page already computes this server-side; a client-side TS copy would diverge from the caregiver Jinja copy, breaking the "same dashboard" invariant. |
| 2 | What the graph plots | **One hero "Overall steadiness" line from `composite_z`** over full history with tier band; each plain-language group shown as a **drifting/steady status chip** from the per-group boolean. Raw per-metric graphs move to the **Developer** view only. | `composite_z` is the documented Mahalanobis composite (§9); per-group booleans back the AND-gate. Avoids inventing a 0-100 display score (desktop `CLAUDE.md` invariant). The composite line shows the flat→dip-recovers→drift-climbs demo shape (§13). |
| 3 | Time axis | **Range filters: "Last month" / "Last year" / "All time"**, x-axis adapts (daily ticks when zoomed, month ticks when wide). Endpoint returns full history; frontend windows client-side. | Preserves day-level shape (holiday recovery + drift onset only visible at daily resolution) while giving the "month-by-month" reading. Cheap at ~120–180 points. |
| 4 | Calibrating state | **Minimal flag + banner.** Endpoint returns `calibrating` + `usable_day_count`; dashboard shows "Learning your rhythm — day N of 42" instead of trends when calibrating. Full-polish screen deferred to a pitch slide (§6). | The demo seeds 120 days so calibrating never shows in the demo; building the flag is mainly to keep the endpoint from mis-tiering/crashing on a short history and to serve a genuinely fresh install. |
| 5 | Shared replay logic | **One shared v2 replay helper** feeds `/dashboard`, the caregiver page, and self-status. | Fixes the v1→v2 bug (below) everywhere at once and guarantees identical computation for user + caregiver. |

## 3. Known issues this milestone fixes

- **Wrong detector on read paths (bug).** `api/app/routes/caregiver.py` and
  `api/app/routes/self_status.py` instantiate `DriftDetector` (v1, comparison-only) while the
  frozen `config/detection.yaml` and `demo.py` use `DriftDetectorV2` (the shipped detector,
  Checkpoint 3). The caregiver dashboard and self-status are running v1 against v2-tuned
  thresholds. The shared replay helper standardizes all read paths on **`DriftDetectorV2`**.
- **Baseline-window doc mismatch.** Design doc §6 states a 21-usable-day baseline (min 14);
  the frozen v2 config uses `baseline_usable_days: 42`. Calibrating copy must read "of 42".
  Update design doc §6 (and any desktop copy) to the shipped 42, or record the divergence
  explicitly. Flagged for owner; not silently reconciled.
- **History graphs are fake.** `desktop/src/renderer/app.ts` `HISTORY_VECTORS` (12 hardcoded
  vectors) drive the History view; it is disconnected from the DB. This milestone deletes that
  array and wires the real endpoint.

## 4. Dashboard model contract (the shared JSON)

`GET /v1/users/{user_id}/dashboard` (no auth in demo/M1, matching `self-status`), returns:

```jsonc
{
  "user_id": "usr_demo_001",
  "calibrating": false,               // true while usable_day_count < baseline_usable_days
  "usable_day_count": 118,
  "baseline_usable_days": 42,
  "tier": "tier_1",
  "status": {                          // from caregiver.py _STATUS_COPY, second-person for user
    "headline": "A small shift worth noting.",
    "detail": "A few patterns have wobbled a little recently..."
  },
  "groups": [                          // labels from FEATURE_GROUP_LABELS
    { "key": "keystroke",  "label": "Typing rhythm",    "drifting": true  },
    { "key": "mouse",      "label": "Mouse steadiness",  "drifting": false },
    { "key": "linguistic", "label": "Writing clarity",   "drifting": false },
    { "key": "usage",      "label": "Routine shape",     "drifting": false }  // low-weight, muted
  ],
  "overall_steadiness": [              // one point per stored day, replayed
    { "date": "2026-03-15", "composite_z": 0.4, "tier": 0 },
    { "date": "2026-03-16", "composite_z": 0.5, "tier": 0 }
    // ... full history; composite_z null for pre-freeze calibrating days
  ],
  "caregiver_disclosure": { "shared": false, "display_name": null }  // reuse self_status logic
}
```

The caregiver page derives everything it renders today (display_name, headline, detail,
`drifting_labels`, tier trend) from this same model — it renders `status`, the `groups` where
`drifting`, and a tier sparkline from `overall_steadiness[].tier`.

## 5. Scope breakdown (slices)

### 5.1 API — shared v2 replay + dashboard model (`api/app/detection/` or `app/dashboard/`) — DONE 2026-07-07 (`api/app/dashboard/model.py`)
- New `build_dashboard_model(rows, config) -> DashboardModel`: replays `DriftDetectorV2` over
  the day rows, collecting per-day `(date, composite_z, tier)` and the latest result's
  `feature_group_drift_status`; computes `calibrating`/`usable_day_count` from the usable-day
  count vs `baseline_usable_days`; maps groups via `FEATURE_GROUP_LABELS`; selects status copy.
- Unit tests: stable history → tier_0, no drifting groups; drift history → tier_2, keystroke
  drifting; short history (< 42 usable) → `calibrating: true`, no bogus tier surfaced.

### 5.2 API — `GET /v1/users/{user_id}/dashboard` — DONE 2026-07-07 (`api/app/routes/dashboard.py`)
- New route in `app/routes/` (register in `main.py`), returns the model; 404 on unknown user
  with no history, calibrating model for short history. Serializer + response schema (pydantic).
- Contract tests mirroring `daily_features`/`self_status` route tests.

### 5.3 API — refactor caregiver + self-status onto the helper — DONE 2026-07-07 (`app/notifications/disclosure.py`; both routes on `build_dashboard_model`/v2)
- `caregiver.py` `_run_detection` → call `build_dashboard_model`; render template from it
  (keeps `caregiver_dashboard.html`; may pass a tier sparkline from `overall_steadiness`).
- `self_status.py` `_detect_latest` → derive tier + disclosure from the same helper.
- Both now on `DriftDetectorV2`. Update/expand their tests.

### 5.4 Desktop — dashboard client — DONE 2026-07-07 (`fetchDashboard()` + IPC/preload bridge)
- Add `fetchDashboard()` to `desktop/src/sync/dailyFeatureClient.ts` hitting
  `/v1/users/{DEMO_USER_ID}/dashboard`; add `DashboardModel` types. Client tests for shape.

### 5.5 Desktop — overall-steadiness trend + range filters (`app.ts`) — DONE 2026-07-07 (HISTORY_VECTORS deleted; real trend + Last month/Last year/All time)
- Delete `HISTORY_VECTORS` and the raw-per-metric History graphs from the user-facing view
  (raw graphs live in the Developer view only).
- Render the `overall_steadiness` series as an SVG line (reuse/adapt existing
  `renderRawHistoryGraph` SVG machinery) with a calm baseline band and tier shading.
- Range filter control (Last month / Last year / All time) windowing the series client-side,
  adaptive x-axis ticks. **Orientation (recommended default):** plot as "distance from your
  usual" (up = more change) with tier-driven headline copy; do NOT synthesize a 0-100 score.

### 5.6 Desktop — group chips + tier surfacing — DONE 2026-07-07 (status panel + chips, usage muted, disclosure note)
- Render `groups[]` as plain-language status chips (drifting / steady), `usage` muted.
- Surface `status.headline`/`status.detail` and the tier in non-alarming copy on the dashboard
  (currently the user view shows no tier at all). Reuse `caregiver_disclosure` copy if shared.

### 5.7 Desktop — calibrating banner — DONE 2026-07-07 ("Learning your rhythm — day N of {baseline_usable_days}" + progress)
- When `calibrating`, show "Learning your rhythm — day N of {baseline_usable_days}" with a
  progress indicator instead of the trend; hide tier/drift language entirely.

### 5.8 Docs — DONE 2026-07-07 (API.md + SCHEMAS.md DashboardModel, CLAUDE.md tables, desktop rules-view resynced to detection.yaml, design-doc §6 42-day note)
- Register `/v1/users/{id}/dashboard` in `docs/API.md` (currently "planned/not registered"),
  add the model to `docs/SCHEMAS.md`, update `CLAUDE.md` endpoint table.
- Resolve the 21-vs-42 baseline note in design doc §6 (owner decision).

## 6. Explicitly out of scope (M4)

- Detection-results **persistence** — re-run on demand; unchanged from current pattern.
- Real per-user **auth** on `/dashboard` — none in demo, path carries `user_id` like self-status.
- **Per-group continuous** steadiness lines — chips only (booleans), per decision #2.
- **Month-averaged** downsampling for very long histories — daily dots suffice at demo scale;
  revisit only if point counts get large.
- **Wedge features / semantic coherence** — M6 stretch, not dashboard work.
- The unresolved **M3 sensitivity** target — separate owner decision, does not block M4.

## 7. Done when

- The desktop History/Dashboard view shows the **real seeded history** (run
  `uv run python -m app.synthetic seed-demo --scenario stable|holiday-dip|drift`), not
  `HISTORY_VECTORS`.
- The full demo shape is visible from real data: **flat baseline → holiday dip (no alarm) →
  sustained drift (tier climbs)** on the `drift` seed.
- User dashboard and caregiver page render the **same** tier, status copy, and drifting groups
  for the same user (shared helper), both on v2.
- Range filters re-window the trend and axis; a short-history user shows the calibrating banner
  and never a bogus tier.
- `bash ./scripts/check.sh --skip-install` passes (api + desktop lint/type/test).

## 8. Open sub-decisions (recommended defaults chosen; owner may override)

- **Composite line orientation/copy** — recommended: "distance from your usual", up = more
  change, calm band, tier-driven headline. Alternative: invert into a labeled "steadiness"
  reading (needs a documented transform to satisfy the no-invented-score invariant).
- **`usage` group visibility** — recommended: show muted ("Routine shape", low-weight note),
  since it does not count toward Tier 2. Alternative: hide from the user view entirely.
- **Baseline number** — recommended: update design doc §6 to the shipped 42 usable days.
