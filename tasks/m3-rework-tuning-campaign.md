# M3 Rework — C1 Tuning Campaign (drift-detector-v1 on the multi-latent world)

Date: 2026-07-07
Plan: `tasks/plan-m3-detection-rework.md` Task C1
World: frozen at `fcc8bd2d7891…` (`tasks/m3-checkpoint2-freeze.md`); tune profile only.
Selection metric: % of spec-magnitude (1.5σ) drift users detected within 56 days
(the §14a target metric), gated by stable ever-Tier2 ≤ 2% and confound ever-Tier2 ≤ 6%
point estimates (same gates as slice 6, matching the Wilson-bound targets at the new
cohort sizes).

## Reference points (tune profile, world fcc8bd2d7891)

| Detector | spec ≤56d | detected ever (1.5σ main cohort) | median d | stable ever-T2 | confound ever-T2 |
|---|---|---|---|---|---|
| oracle-bound-v1 (all_domains, k=0.25, h=8) | 89% [81.4–93.7] | 100/100 | 42.5 | 3/300 (1.0%) | 2/100 (2.0%) |
| stub-zscore-v0 | 0% [0.0–3.7] | 0/100 | n/a | 0/300 | 5/100 (5.0%) |
| drift-detector-v1 (slice-6 config, untuned for this world) | 5% | 15/100 | 86 | 5/300 (1.7%) | 2/100 (2.0%) |

The stub's collapse (0% detection + 5% confound false alarms from the motor-excursion
users) is the intended consequence of the world restructure: magnitude-only detection
no longer works; domain-aware fusion is required.

## v1 Stage 1 — CUSUM/shrinkage grid (48 combos)

Grid (tier gates fixed at slice-6 values: min_groups 2, min_metrics 2, sustains 1/1):
covariance_shrinkage ∈ {0.85, 0.95} × allowance_k ∈ {0.25, 0.5} ×
h_feature ∈ {20, 40, 60, 85} × h_composite ∈ {60, 120, 250}.

Result: **6/48 passed the FP gate, all in the harshest corner (h_feature 85), all at
spec ≤56d = 5%** (ever-detected 14–16%, median 85d). The detection/FP tradeoff is a
continuous frontier with no plateau: at thresholds low enough to catch spec drift
(h_feature 20 → spec 61–76%), stable ever-Tier2 is 20–50%. v1's raw-z CUSUMs
accumulate the sticky tired-week latent as if it were drift, so the FP budget forces
thresholds spec drift cannot reach.

Winner (for the record): shrinkage 0.95, k 0.5, h_feature 85, h_composite 120 →
spec ≤56d 5%, ever 16%, median 85d, stable 1.7%, confound 4.0%.

## v1 Stage 2 — domain-AND tier gate (12 combos)

Grid: allowance_k ∈ {0.25, 0.5} × h_feature ∈ {20, 40, 60} × h_composite ∈ {60, 120}
× tier2_min_groups = 3.

Result: min_groups=3 buys real FP headroom (h_feature 40 now passes the gate instead
of 85), but the best passing combo is still **spec ≤56d = 4%** (ever 16%, median 68d).
Conclusion: v1's per-feature raw-z accumulation is the binding constraint; no tier
gate rescues it. **Retuned v1 sits at ~5% vs the 89% oracle ceiling → detector v2
justified (plan C2 condition met).**

## v2 iteration 1 — per-feature whitened CUSUMs (48 combos)

`drift-detector-v2` initial design: per-feature whitened (AR(1)-innovation) CUSUMs,
direction-corrected one-sided pooled composite, winsorize ±4.
Grid: k ∈ {0.25, 0.5} × h_feature ∈ {5, 10, 15, 20} × h_composite ∈ {20, 40, 80} ×
min_groups ∈ {2, 3}. Result: **0/48 passed**; best near-miss spec 16% at stable 2.3%.
Diagnosis: a single metric's whitened innovations are dominated by per-metric white
measurement noise — individual features can never accumulate spec-level drift, so the
group gate (≥2 alarmed metrics) starves.

## v2 iteration 2 — group-pooled evidence (48 combos)

Revision: drift evidence per group = one CUSUM over the group's mean
direction-corrected whitened z (detect-then-fuse at group level, the oracle's
structure with estimated states); group alarm = pooled CUSUM alarm; ±4 clip applied
to pooled statistics too.

Grid: k ∈ {0.25, 0.5} × h_feature ∈ {4, 8, 12, 16} × h_composite ∈ {8, 16, 32} ×
min_groups ∈ {2, 3}. Result: **detection power now matches the oracle at loose
thresholds (spec ≤56d up to 89%)** — but 0/48 passed the FP gate (best stable 13.3%).

## v2 iteration 3 — harsher thresholds (18 combos)

Grid: k ∈ {0.5, 0.75} × h_feature ∈ {20, 28, 36} × h_composite ∈ {48, 72, 96} ×
min_groups 3. Result: 5/18 passed; best passing **spec ≤56d = 5% (ever 21%, median
55d)** — k 0.75, h_feature 36, h_composite 48.

**Root cause of the remaining FP tail (both detectors):** per-user calibration bias.
Reference SDs are estimated in-sample from the 21-day baseline (~20 innovation
samples); users whose estimate lands low get chronically inflated evidence statistics
and cross ANY threshold given 160 days — raising h starves detection for everyone
else first. The oracle is immune because it knows the true parameters. This is a
calibration-robustness problem, not an accumulator-form problem.

## v2 iteration 4 — 42-day baseline (calibration stage)

Grid: baseline_usable_days 42 × k ∈ {0.5, 0.75} × h_feature ∈ {12, 16, 20, 28} ×
h_composite ∈ {24, 48, 72} × min_groups 3. (Doubling the calibration window halves
reference-SD estimation error; drift onsets at day 75–95 so a 42-day baseline still
freezes well before onset.)

Result: 12/24 passed the gate; the calibration hypothesis confirmed directionally —
the passing frontier more than doubled. Best passing: **spec ≤56d = 12% (ever 31%,
median 61d)** at baseline 42d, k 0.75, h_feature 20, h_composite 24, min_groups 3
(stable 2.0%, confound 6.0%). Runner-up with more FP margin: k 0.75, h_feature 12,
h_composite 48 → spec 8%, ever 31%, stable 1.3%.

## Campaign conclusion (Checkpoint 3 input)

| Detector (best FP-gated config, tune profile) | spec ≤56d | ever detected | median d |
|---|---|---|---|
| oracle-bound-v1 (ceiling) | **89%** | 100% | 42.5 |
| drift-detector-v2 (42d baseline, pooled groups) | **12%** | 31% | 61 |
| drift-detector-v1 (retuned, either gate structure) | 5% | 16% | 85 |
| stub-zscore-v0 | 0% | 0% | n/a |

1. v2 (group-pooled whitened evidence + domain-AND gate) beats retuned v1 on every
   axis and demonstrably has oracle-level detection power (89% at loose thresholds) —
   the remaining gap is entirely spent buying false-positive control.
2. The binding defect is now precisely located: **per-user in-sample reference-SD
   bias**. Concrete v2.1 directions, in expected-value order:
   a. Regularize the pooled reference SD: df-corrected inflation (chi-square upper
      quantile) or Bayesian blend toward a cross-metric theoretical prior — directly
      removes the chronic-hot-user tail without starving detection.
   b. Split-baseline / leave-one-out reference (fit whitening on one half, reference
      distribution on the other).
   c. Optionally revisit `recovery` semantics for v2 (band 0.5 was tuned for v1's
      composite scale).
3. **Recommendation: do NOT burn the report-profile run yet** (Phase D pre-registration
   discipline). At 12% vs an 80% target there is no publishable claim; the v2.1
   calibration fix is identified, cheap, and has a measured ceiling of 89% to close
   toward. Freeze nothing; hand off.

Anti-leakage note: every run above was `--profile tune`; the report profile remains
untouched. `api/config/detection.yaml` still carries the slice-6 frozen values —
candidate configs live only in this doc and in sweep console logs (reports were run
with `--no-write-reports`).
