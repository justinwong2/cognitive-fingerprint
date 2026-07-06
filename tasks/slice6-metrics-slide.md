# M3 Detection Metrics Slide

Source profile: `report`
World config hash: `4607507738a63ece892dbbbc68351bb2f6869eb33753e18c60131713797c9435`

| Detector | Detection config hash | Stable Tier 2 FP | Confound Tier 2 FP | Drift detected | Median TTD | Within 42d | MDD |
|---|---|---:|---:|---:|---:|---:|---|
| `drift-detector-v1` | `773500110a5f` | 1.0% | 4.0% | 49/50 (98.0%) | 60.0 days | 10.0% | n/a |
| `stub-zscore-v0` | n/a | 0.0% | 16.0% | 47/50 (94.0%) | 48.0 days | 28.0% | n/a |

## Minimum Detectable Drift Curve

Detection rate within 56 days; MDD threshold is 80%.

| Magnitude sigma | `drift-detector-v1` | `stub-zscore-v0` |
|---:|---:|---:|
| 0.50 | 2.0% | 0.0% |
| 0.75 | 2.0% | 0.0% |
| 1.00 | 2.0% | 0.0% |
| 1.25 | 2.0% | 0.0% |
| 1.50 | 4.0% | 2.0% |
| 2.00 | 6.0% | 4.0% |

## Finding

The real detector reduces confound Tier 2 false positives versus the stub
(4.0% vs 16.0%) but still misses the report target of zero Tier 2 on stable and
confound cohorts. It also detects sustained drift too late for the 4-6 week
target on the report seed namespace. This result should be presented as a
prototype finding, not a diagnostic claim and not a polished effectiveness
claim.
