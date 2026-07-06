# Detection Engine

Status: Canonical M3 spec
Date: 2026-07-06
Implementation: `api/app/detection/`
Config: `api/config/detection.yaml`
Source plan: `tasks/plan-milestone3.md`
Tuning record: `tasks/slice6-tuning-campaign.md`

## Purpose

The M3 detection engine is a streaming, per-person drift detector for anonymous
daily aggregate feature vectors. It is not a diagnostic model, not a supervised
classifier, and not a cross-person score. It compares each user only with that
user's own frozen baseline and produces an alert tier that later milestones can
surface in quiet self-view copy or opt-in caregiver workflows.

The detector runs as an in-memory library behind the `Detector` protocol. During
M3 the synthetic evaluation harness is the only caller. Production ingestion,
baseline persistence, dashboard reads, notification deduplication, and email
delivery are later milestones.

## Package Path Map

```text
api/config/detection.yaml      Frozen file-based detection config

api/app/detection/
  types.py                     Tier, TierState, DetectionResult, Detector protocol
  config.py                    Pydantic config models, loader, config hash
  baseline.py                  Frozen baseline and shrunk covariance math
  scoring.py                   Direction-corrected z-scores and Mahalanobis score
  cusum.py                     One-sided and optional two-sided CUSUM accumulator
  tiers.py                     Group aggregation, sticky tiers, recovery, episodes
  detector.py                  DriftDetector assembly, name drift-detector-v1

api/app/synthetic/
  __main__.py                  evaluate CLI: --detector, --detection-config, --set
  harness.py                   Streaming evaluation loop and report JSON
  overrides.py                 Repeatable dotted-path sweep overrides
  stub_detector.py             M2 comparison detector, stub-zscore-v0

api/reports/                   Generated JSON reports; gitignored
```

## Streaming Contract

The harness creates one fresh detector per user, calls `start_user()`, then feeds
emitted days in date order:

```python
start_user() -> None
observe_day(day: DailyFeatureVectorRequest) -> TierState
```

`DriftDetector.observe_day()` returns `DetectionResult`, which extends
`TierState`. The harness currently reads `.tier`; later dashboard and alert
code can read the enriched fields: composite score, group drift status,
per-feature CUSUM levels, open episode, and recovery-reset flag.

Thin days with `quality.usable_day == false` are treated as missing data. They
do not feed the baseline, CUSUM accumulators, tier sustain counters, or the
recovery counter. Absent days are not emitted at all.

## Algorithm

### 1. Baseline Freeze

For each user, `BaselineAccumulator` collects the first
`baseline.baseline_usable_days` usable days. The frozen M3 value is 21. Before
the baseline freezes, every observation returns Tier 0 and no CUSUM evidence is
advanced.

At freeze, the detector computes:

- Per-metric means.
- Per-metric standard deviations with `baseline.sd_floor`.
- Observed covariance across the baseline rows.
- A shrunk covariance matrix:

```text
Sigma_used = (1 - alpha) * Sigma_observed + alpha * diag(Sigma_observed)
```

`alpha` is `baseline.covariance_shrinkage`. It has a hard lower bound of 0.1
and a condition-number guard before inversion. This keeps the 18-dimensional
baseline usable with only 21 rows, where a raw covariance estimate would be
near-singular and noisy.

The baseline is frozen for the MVP. Slow adaptation is roadmap work, not M3.

### 2. Direction-Corrected Z-Scores

Each scored day is flattened in the exact order of the direction table. Raw
z-scores are computed against the frozen baseline:

```text
z = (value - baseline_mean) / baseline_sd
```

The direction table flips signs so positive always means "more concerning" for
the user's own baseline:

- `higher_worse`: use `z`.
- `lower_worse`: use `-z`.
- `both`: use `z` and attach a two-sided CUSUM to that metric.

`direction: both` is reserved for genuinely ambiguous future metrics. The
current frozen table uses one-sided directions only.

### 3. Mahalanobis Composite

The detector computes Mahalanobis distance `D` using the shrunk inverse
covariance. This gives one composite distance that can reflect unusual
combinations of feature movements, not just independent per-feature shifts.

At baseline freeze, the detector also computes an empirical reference from the
baseline days themselves: each baseline row is scored against the frozen
baseline, and the mean and SD of those baseline Mahalanobis distances become the
per-person composite reference. Post-baseline days are converted to:

```text
composite_z = (D - baseline_D_mean) / baseline_D_sd
```

The composite score then feeds the same CUSUM class as individual features.

### 4. CUSUM Accumulation

Each configured metric has a CUSUM accumulator. The composite score has one more
accumulator of the same class.

For one-sided evidence:

```text
S = max(0, S + corrected_z - allowance_k)
alarm when S >= threshold_h
```

The allowance is fixed at `cusum.allowance_k = 0.50`. Feature accumulators use
`cusum.h_feature`; the composite accumulator uses `cusum.h_composite`.
Improvement, represented by negative corrected z-scores, drains one-sided
evidence rather than alarming.

### 5. Group Aggregation

A feature group is drifting when at least
`tiers.group_alarm_min_metrics` of its configured metrics are in CUSUM alarm.
The frozen value is 2.

Groups can be marked with `counts_toward_multisignal`. In the frozen M3 config:

| Group | Counts toward Tier 2 multi-signal gate |
|---|---|
| `keystroke` | true |
| `mouse` | true |
| `usage` | false |

Usage still contributes to the Mahalanobis composite, but it cannot confirm a
family-facing Tier 2 escalation by itself. In practice, M3 Tier 2 requires the
composite alarm plus agreement from the keystroke and mouse groups.

### 6. Tier Rules

Tier transitions are sticky:

- Legal promotions: Tier 0 -> Tier 1 -> Tier 2.
- Legal demotion: any tier -> Tier 0 only through recovery-reset.
- There is no direct Tier 0 -> Tier 2 skip.
- There is no Tier 2 -> Tier 1 partial recovery state.

Rules:

| Tier | Rule |
|---|---|
| Tier 0 | Baseline, no active sustained drift episode |
| Tier 1 | Composite CUSUM in alarm for `tier1_sustain_days` usable scored days |
| Tier 2 | Composite CUSUM in alarm and at least `tier2_min_groups` eligible groups drifting for `tier2_sustain_days` usable scored days |

The frozen sustain values are one usable day for Tier 1 and one usable day for
Tier 2 because the tuned CUSUM thresholds carry the persistence burden.

### 7. Recovery-Reset

Recovery is a separate exit rule. If `abs(composite_z)` stays within
`recovery.recovery_band` for `recovery.recovery_days` consecutive usable scored
days, the detector:

1. Resets every feature CUSUM and the composite CUSUM to zero.
2. Demotes to Tier 0.
3. Closes the open episode.
4. Returns `recovery_reset = true` on that day's `DetectionResult`.

The frozen recovery band is 0.50 and the frozen recovery run length is 7 usable
days. Thin days do not advance the recovery run.

This is the streaming replacement for retrospective change-point segmentation.
It erases accumulated evidence after a recovered dip so a later drift starts
without a head start.

### 8. Episodes

An episode opens when a user leaves Tier 0. The in-memory episode records:

- `episode_id`
- `user_id`
- `started_on`
- `max_tier`

The episode id is currently deterministic within a detector stream:
`{user_id}:{started_on}:{sequence}`. M5 alert deduplication will use episode
identity so one sustained episode can produce at most one caregiver alert.

## Direction Table

Source tags mean:

- `researched`: anchored to cited typing/computer-use literature or public HCI
  norms used by the M2 synthetic-data spec.
- `design-doc`: directional effect comes from project research notes.
- `assumed`: engineering prior chosen for plausible synthetic data only.

| Group | Metric | Direction | Source tag |
|---|---|---|---|
| keystroke | `flight_time_median_ms` | `higher_worse` | researched |
| keystroke | `flight_time_iqr_ms` | `higher_worse` | researched |
| keystroke | `hold_time_median_ms` | `higher_worse` | researched |
| keystroke | `hold_time_iqr_ms` | `higher_worse` | researched |
| keystroke | `typing_speed_keys_per_min` | `lower_worse` | researched |
| keystroke | `backspace_rate_per_100_keys` | `higher_worse` | assumed |
| keystroke | `pause_rate_per_100_keys` | `higher_worse` | design-doc |
| mouse | `movement_speed_mean` | `lower_worse` | assumed |
| mouse | `movement_speed_variability` | `higher_worse` | design-doc |
| mouse | `path_efficiency` | `lower_worse` | design-doc |
| mouse | `pause_count` | `higher_worse` | design-doc |
| mouse | `pause_duration_mean_ms` | `higher_worse` | design-doc |
| mouse | `click_rate_per_min` | `lower_worse` | assumed |
| mouse | `movement_count` | `lower_worse` | design-doc |
| usage | `active_minutes` | `lower_worse` | assumed |
| usage | `session_count` | `lower_worse` | assumed |
| usage | `session_length_mean_minutes` | `lower_worse` | assumed |
| usage | `routine_variability` | `higher_worse` | assumed |

This table is both configuration and spec content. Adding a future group such
as `linguistic` requires adding rows here, deciding whether the group counts
toward multi-signal Tier 2, and rerunning the tuning campaign.

## Structural Conventions Vs Tuned Knobs

Structural conventions are design choices. Changing them is not a retune; it is
a detector design change that should update this spec and tests.

| Convention | Frozen value or rule |
|---|---|
| CUSUM allowance `k` | 0.50 |
| Group alarm size | 2 metrics in alarm |
| Tier 2 eligible groups | 2 groups |
| Usage group | visible to composite, ineligible for multi-signal confirmation |
| Recovery band | composite z within +/-0.50 |
| Recovery run | 7 consecutive usable scored days |
| Legal transitions | 0 -> 1 -> 2, and any -> 0 only by recovery-reset |
| Missing or low usage | missing data, not decline evidence |

Tuned knobs are allowed to move through the harness workflow:

| Tuned knob | Frozen value |
|---|---:|
| `baseline.baseline_usable_days` | 21 |
| `baseline.covariance_shrinkage` | 0.90 |
| `cusum.h_feature` | 85.00 |
| `cusum.h_composite` | 250.00 |
| `tiers.tier1_sustain_days` | 1 |
| `tiers.tier2_sustain_days` | 1 |

## Tuning Discipline

Tuning is intentionally small and auditable:

1. Use only the tune profile for sweeps.
2. Apply overrides with repeatable `--set dotted.path=value` flags.
3. Prefer plateaus over isolated peaks.
4. Freeze chosen values into `api/config/detection.yaml`.
5. Run the report profile exactly once for the frozen config.
6. Treat missed report targets as findings, not permission to retune on the
   report seed namespace.

Seeds are code-owned. They are not YAML settings, not CLI flags, and not
settable via `--set`.

Install dependencies once:

```powershell
cd api
uv sync --extra dev
```

Example tune sweeps:

```powershell
cd api
uv run python -m app.synthetic evaluate --profile tune --detector drift --set detection.cusum.h_feature=85 --set detection.cusum.h_composite=250 --set detection.baseline.covariance_shrinkage=0.9 --set detection.tiers.tier1_sustain_days=1 --set detection.tiers.tier2_sustain_days=1
uv run python -m app.synthetic evaluate --profile tune --detector drift --set detection.baseline.baseline_usable_days=28
uv run python -m app.synthetic evaluate --profile tune --detector drift --set detection.baseline.baseline_usable_days=42
```

After freezing the file, run report once:

```powershell
uv run python -m app.synthetic evaluate --profile report --detector drift
uv run python -m app.synthetic evaluate --profile report --detector stub
```

The stub command is for the comparison slide. It does not use detection config,
so its report has `detection_config_hash: null`.

Every report records:

- Detector name.
- Profile.
- World config hash.
- Detection config hash for `drift-detector-v1`.
- Full world config snapshot.
- Applied overrides.
- False-positive, time-to-detection, and minimum-detectable-drift metrics.

## Slice 6 Frozen Config And Provenance

The frozen values came from the 2026-07-06 tune-profile sweep recorded in
`tasks/slice6-tuning-campaign.md`. The generated JSON reports live under
`api/reports/` and are gitignored, so the task note is the committed campaign
ledger.

The selected plateau was the high-shrinkage, no-false-Tier-2 tune-profile
region around:

- `h_feature`: 85 to 90
- `h_composite`: 250 to 300
- `covariance_shrinkage`: 0.90
- Tier sustain days: 1 / 1

Frozen detection config hash for the report-profile drift run:

```text
773500110a5fb5f50aa8839115650d1652c136f0553720304064849c0ef2f364
```

Baseline-days sensitivity, holding the final candidate otherwise fixed:

| Baseline usable days | Stable Tier 2 | Confound Tier 2 | Stable Tier 1+ weeks | Drift median days | Within 42d | Outcome |
|---:|---:|---:|---:|---:|---:|---|
| 21 | 0.0% | 0.0% | 4.3% | 56.0 | 16.0% | Kept |
| 28 | 0.0% | 2.0% | 1.0% | 60.0 | 12.0% | Rejected: confound leak plus slower timing |
| 42 | 0.0% | 0.0% | 0.0% | 65.0 | 4.0% | Rejected: slower timing and weaker within-42d detection |

The single report-profile drift run did not meet the design target:

| Target | Report result |
|---|---|
| Stable cohort: zero Tier 2 | 1.0% users ever Tier 2 |
| Confound cohort: zero Tier 2 | 4.0% users ever Tier 2 |
| Drift cohort: Tier 2 within 4-6 weeks | Median 60 days; 10.0% within 42 days |
| MDD reaches 80% within 56 days | No tested magnitude reached 80%; MDD n/a |

The metrics slide note in `tasks/slice6-metrics-slide.md` records the comparison:

| Detector | Stable Tier 2 FP | Confound Tier 2 FP | Drift detected | Median TTD | Within 42d | MDD |
|---|---:|---:|---:|---:|---:|---|
| `drift-detector-v1` | 1.0% | 4.0% | 49/50 (98.0%) | 60.0 days | 10.0% | n/a |
| `stub-zscore-v0` | 0.0% | 16.0% | 47/50 (94.0%) | 48.0 days | 28.0% | n/a |

This is a prototype finding: the real detector reduced confound Tier 2 false
positives versus the stub but remained too slow and not quiet enough on the
report seed namespace. It must not be described as clinical effectiveness.

## Caveats

- The in-sample composite reference is biased because the baseline days define
  and evaluate the baseline. M3 accepts this as a conservative engineering
  tradeoff absorbed by threshold tuning; it avoids a theoretical chi-square
  reference that does not match the shrunk, non-Gaussian synthetic world.
- Shrinkage is necessary because 18 metrics and 21 baseline rows make raw
  covariance unstable. High shrinkage loses some correlation signal but keeps
  the inverse numerically usable.
- A temporary dip that fully recovers should reset accumulated evidence. A dip
  that does not recover is indistinguishable from sustained decline-like drift
  by design in this streaming MVP.
- Absence and low usage stay missing data. They should never be treated as
  decline evidence.
- The synthetic harness validates pipeline behavior and detector behavior in a
  repeatable synthetic world. It does not validate that real cognitive decline
  has this exact feature shape.
- The detector is not wired to ingestion or Postgres in M3. That stateful
  production path starts in M4.

## Testing Contract

Detection tests validate mechanics with injected fixture configs:

- Config validation and config hashes.
- Baseline freeze, SD floor, covariance shrinkage, and inverse guards.
- Direction correction and Mahalanobis scoring.
- CUSUM accumulation, draining, alarm, two-sided mode, and reset.
- Tier transition invariants, group eligibility, recovery-reset, and episodes.
- DriftDetector streaming behavior, thin-day handling, and enriched results.
- Synthetic CLI detector selection, `--set` overrides, report hashes, and seed
  protections.

Tests must not read `api/config/detection.yaml` for effectiveness assertions.
Retuning the frozen file should not break the mechanics suite. Effectiveness
belongs only in labeled harness reports with profile and config hash.
