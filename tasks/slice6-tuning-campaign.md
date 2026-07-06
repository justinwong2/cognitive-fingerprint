# Slice 6 Tuning Campaign

Status: Complete
Date: 2026-07-06
Profile discipline: tune-profile sweeps only; one drift report-profile run after freezing config.

## Frozen Config

Frozen in `api/config/detection.yaml` from the tune-profile sweep trail:

| Knob | Frozen value | Rationale |
|---|---:|---|
| `baseline.baseline_usable_days` | 21 | 28 leaked one confound Tier 2 on the final candidate and 42 delayed detection further. |
| `baseline.covariance_shrinkage` | 0.90 | High-shrinkage plateau; 0.8 raised Tier 1 noise, 1.0 was cleaner but slightly slower. |
| `cusum.h_feature` | 85.00 | Fastest sampled no-false-Tier-2 feature threshold with h_composite 250 and shrinkage 0.9. |
| `cusum.h_composite` | 250.00 | Lower edge that preserved zero Tier 2 FP on tune and kept stable Tier 1+ user-weeks below 5%. |
| `tiers.tier1_sustain_days` | 1 | High CUSUM thresholds carried persistence; 1/1 improved timing without tune-profile Tier 2 FP. |
| `tiers.tier2_sustain_days` | 1 | Same as Tier 1 sustain. |

The frozen config hash used by the report-profile drift run is
`773500110a5fb5f50aa8839115650d1652c136f0553720304064849c0ef2f364`.

## Sweep Trail

All rows below were run with `uv run python -m app.synthetic evaluate --profile tune`
and recorded in gitignored `api/reports/eval_tune_drift-detector-v1_*.json`
with `applied_overrides`.

| Report file | Key overrides | Stable Tier 2 | Confound Tier 2 | Stable Tier 1+ weeks | Drift median days | Within 42d |
|---|---|---:|---:|---:|---:|---:|
| `eval_tune_drift-detector-v1_20260706T040501_663276+0000.json` | none | 73.0% | 84.0% | 83.1% | 1.5 | 100.0% |
| `eval_tune_drift-detector-v1_20260706T040533_808997+0000.json` | h_feature 20, h_composite 50, sustain 7/10, shrinkage 0.8 | 23.0% | 38.0% | 49.0% | 39.0 | 62.0% |
| `eval_tune_drift-detector-v1_20260706T040720_690374+0000.json` | h_feature 120, h_composite 30, sustain 5/5, shrinkage 0.8 | 0.0% | 0.0% | 59.6% | 71.5 | 4.0% |
| `eval_tune_drift-detector-v1_20260706T041141_684619+0000.json` | h_feature 90, h_composite 300, sustain 1/1, shrinkage 0.9 | 0.0% | 0.0% | 3.0% | 58.5 | 8.0% |
| `eval_tune_drift-detector-v1_20260706T041155_278507+0000.json` | h_feature 80, h_composite 300, sustain 1/1, shrinkage 0.9 | 0.0% | 2.0% | 3.0% | 57.0 | 12.0% |
| `eval_tune_drift-detector-v1_20260706T041208_300996+0000.json` | h_feature 85, h_composite 300, sustain 1/1, shrinkage 0.9 | 0.0% | 0.0% | 3.0% | 57.0 | 10.0% |
| `eval_tune_drift-detector-v1_20260706T041224_929031+0000.json` | h_feature 85, h_composite 280, sustain 1/1, shrinkage 0.9 | 0.0% | 0.0% | 3.3% | 57.0 | 12.0% |
| `eval_tune_drift-detector-v1_20260706T041240_630077+0000.json` | h_feature 85, h_composite 250, sustain 1/1, shrinkage 0.9 | 0.0% | 0.0% | 4.3% | 56.0 | 16.0% |
| `eval_tune_drift-detector-v1_20260706T041257_814847+0000.json` | h_feature 85, h_composite 250, sustain 1/1, shrinkage 0.8 | 0.0% | 0.0% | 6.9% | 56.0 | 18.0% |
| `eval_tune_drift-detector-v1_20260706T041313_043297+0000.json` | h_feature 85, h_composite 250, sustain 1/1, shrinkage 1.0 | 0.0% | 0.0% | 2.7% | 57.0 | 12.0% |

## Baseline-Days Sensitivity

Final-candidate values except for `baseline.baseline_usable_days`.

| Report file | Baseline days | Stable Tier 2 | Confound Tier 2 | Stable Tier 1+ weeks | Drift median days | Within 42d | Outcome |
|---|---:|---:|---:|---:|---:|---:|---|
| `eval_tune_drift-detector-v1_20260706T041240_630077+0000.json` | 21 | 0.0% | 0.0% | 4.3% | 56.0 | 16.0% | Kept. |
| `eval_tune_drift-detector-v1_20260706T041328_467500+0000.json` | 28 | 0.0% | 2.0% | 1.0% | 60.0 | 12.0% | Rejected: confound leak plus slower timing. |
| `eval_tune_drift-detector-v1_20260706T041343_802030+0000.json` | 42 | 0.0% | 0.0% | 0.0% | 65.0 | 4.0% | Rejected: slower timing and weaker within-42d detection. |

## One Report Run

After freezing `api/config/detection.yaml`, the drift detector was run exactly once:

```bash
uv run python -m app.synthetic evaluate --profile report
```

Report: `api/reports/eval_report_drift-detector-v1_20260706T041414_845569+0000.json`

The report-profile result did not meet the design-doc target:

| Target | Report result |
|---|---|
| Stable cohort: zero Tier 2 | 1.0% users ever Tier 2 |
| Confound cohort: zero Tier 2 | 4.0% users ever Tier 2 |
| Drift cohort: Tier 2 within 4-6 weeks | Median 60 days; 10.0% within 42 days |
| MDD curve reaches 80% within 56 days | No tested magnitude reached 80%; MDD `n/a` |

This is a slice 6 finding, not a reason to retune against the report profile.
The tune-profile plateau did not transfer cleanly to the disjoint report seed
namespace. Future work should treat this as a detector-structure or synthetic
world calibration question, not as an invitation to re-run report until it looks
better.

Stub comparison was run once for the metrics slide:

```bash
uv run python -m app.synthetic evaluate --profile report --detector stub
```

Report: `api/reports/eval_report_stub-zscore-v0_20260706T041429_218361+0000.json`
