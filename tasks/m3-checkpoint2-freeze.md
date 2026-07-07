# M3 Rework — Checkpoint 2 Constants Freeze

Date: 2026-07-07
Plan: `tasks/plan-m3-detection-rework.md` Phase B → C gate.

## Frozen artifacts

| Artifact | Hash / state |
|---|---|
| World config (`api/app/synthetic/config/default.yaml`) | `fcc8bd2d7891fc4dc9d23fe30a6868e47fd99979cfb979cd928a14ab54f32a13` |
| Detection config (`api/config/detection.yaml`, 24 rows, pre-retune slice-6 thresholds) | `056c77314cc94a09f786a91e54b428885febf2ba356b33107ad8604cc17f31a5` |
| Oracle defaults | rule `all_domains`, k 0.25, h 8.0 (tune-profile sweep, `scripts/oracle_sweep.py`) |

The world config hash covers every generator constant: the three-latent factor model
(global AR 0.88/0.48; motor+linguistic AR 0.70/0.51), group weights (0.70/1.00 weighted groups,
usage global-only), drift (magnitude 1.5, domain loadings motor 1.0 / linguistic 0.75, jitter
0.10), confounds (holiday; illness 5.0 on global with parity rationale; motor excursion 2.5 for
14–21 days), cohorts 300/100/100, and the 24-metric table with source tags (canonical location:
YAML comments).

## Rules now in force (from the plan)

- World constants change ONLY with a documented realism justification — never in response to
  detector metrics.
- All Phase C tuning runs on `--profile tune`. The report profile is untouched until D1, which
  runs ONCE.
- Cohort sizes are fixed (Checkpoint 1 decision); coarse sweep grids may shrink cohorts via
  `--set world.cohorts.*` overrides but candidate configs are confirmed at full size.

## Ceiling context for Phase C (tune profile)

Oracle (all_domains, k 0.25, h 8): 89% ≤56d [81.4–93.7] at spec 1.5σ, median 42.5d,
stable FP 3/300, confound FP 2/100. Untuned v1 on the same world: 15/100 detected at spec,
median 86d, stable 5/300, confound 2/100. The gap is the Phase C target; if retuned v1 stays
materially below the ceiling, C2 builds `drift-detector-v2` (whitening → direction-corrected
one-sided composite → out-of-sample reference → winsorize ±4).
