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

## v2.1 iteration 5 — regularized reference SDs (24 combos, 2026-07-07 follow-up run)

Calibration fix implemented (`detector_v2.py`): pooled reference SDs are now a
one-sided 90% upper confidence bound on the true SD — sample SD (ddof=1)
inflated by `sqrt(df / chi2_0.10(df))` (Wilson–Hilferty closed form, no scipy).
At a 42-day baseline (df=41) this deflates every user's evidence scale ~17%
uniformly (absorbed by thresholds) while capping the unlucky-low-reference tail
at 10% of users, directly attacking the chronic-hot-user mechanism.

Grid: baseline 42 × k ∈ {0.5, 0.75} × h_feature ∈ {8, 12, 16, 20} ×
h_composite ∈ {12, 24, 48} × min_groups 3. Result: 13/24 passed the gate; best
passing **spec ≤56d = 16% (ever 36%, median 59d)** at k 0.5, h_feature 20,
h_composite 24 (stable 2.0%, confound 6.0%). Improvement over iteration 4
(12% → 16%) but both leaders sit exactly AT the gate limits — the frontier is
still continuous, so calibration error is no longer the whole story.

**Diagnosis for iteration 6:** the remaining FP driver is structural, not
statistical. Motor/linguistic group pools carry the global latent at weight
0.70, so a sticky tired-month drives all three domain CUSUMs together and the
domain-AND gate cannot reject it. The oracle's winning `all_domains` rule runs
on pure DOMAIN states — v2's pools are contaminated. The usage group is
global-only and drift-blind, which makes it a clean common-mode reference:
regress each domain pool on the usage pool over the baseline window, accumulate
the residual. Tired weeks cancel; drift (absent from usage) passes untouched.

## v2 iteration 6 — common-mode rejection (24 combos)

Implemented (`detector_v2.py`): multisignal-excluded groups (usage) form the
common-mode channel; per-group β fitted on the baseline window (clamped to
[0, 2]), group evidence = pooled corrected innovation − β·(usage pool), with
references recomputed on the residual series (v2.1 regularization retained).
Unit tests: common-mode shift (all groups incl. usage) does not alarm domain
groups; domain-only shift still alarms; β ≈ 1 recovered from crafted
correlated baselines.

Grid: identical to iteration 5. Result: **18/24 passed the gate** (vs 13/24)
and the FP mass collapsed — six passing combos sit at stable 0.0%. Best
passing: **spec ≤56d = 15% (ever 49%, median 69d)** at k 0.5, h_feature 16,
h_composite 12 (stable 1.7%, confound 4.0%). Ever-detection at the frontier
jumped 36% → 49%, confirming the rejection works — but spec-≤56d stayed flat
because the bottleneck MOVED: the composite CUSUM (still an unrejected
all-metric pool carrying the global latent, and required for any Tier 2)
now binds. Evidence: h_composite 12 → 48 collapses spec detection (44% → 11%
at h_feature 8), while loose composite thresholds readmit tired-week FPs
(stable 8.7% at h_f 8 / h_c 12).

**Iteration 7:** reject the composite too — pool multisignal-eligible metrics
only, regress on the usage channel like the groups. Also aligns with the
product invariant that a whole-person low-energy stretch must not raise even
Tier 1. Composite scale drops → grid reaches h_composite 6.

## v2 iteration 7 — common-mode-rejected composite (24 combos)

Grid: k ∈ {0.5, 0.75} × h_feature ∈ {8, 12, 16, 20} × h_composite ∈ {6, 12, 24}
× min_groups 3, baseline 42. Result: 15/24 passed. **The composite constraint
dissolved** — within any h_feature, results are near-identical across
h_composite 6→24 (e.g. spec 15%/15%/15% at h_feature 16), and detection at
loose group thresholds rose again (spec 49% at h_f 8, up from 44%). But the
frontier now sits entirely on GROUP evidence: h_f 8 → stable 8.7%,
h_f 16 → stable 1.7% with spec 15%. Best passing: **spec ≤56d = 15%
(ever 50%, median 69d)** at k 0.5, h_feature 16, h_composite 12.

Remaining FP mechanism at loose h_f: per-user estimation error in the
rejection/whitening chain (β from 41 samples, AR-fit error, finite pooling)
leaves partial global + domain-latent wobble in the residuals. Confound FPs at
h_f 12 (10%) are illness β-residual (a 5σ common shock times β error ~0.1
leaks ~0.5σ·days into domain CUSUMs for weeks).

## v2 iteration 8 — frontier probe: intermediate k/h_f + Tier-2 sustain (12 combos, final stage)

`tier2_sustain_days` is still 1 (slice-6 value) and is a pure FP lever for
noise excursions: sustained drift keeps its alarm state for weeks, while
estimation-noise crossings recover in days. Probe the h_f 12–16 gap with
k ∈ {0.5, 0.6} × h_feature ∈ {12, 14, 16} × h_composite 12 ×
tier2_sustain_days ∈ {1, 3}. This is the final tuning stage: Checkpoint 3
follows on its best gate-passing config.

Result: 7/12 passed. Sustain 3 works as predicted — at k 0.6 / h_feature 12 it
turns a gate-failing combo (confound 8%) into the new best passing config:
**spec ≤56d = 17% (ever 47%, median 70d)** at stable 1.3% / confound 6.0%.
The k 0.5 / h_f 16 / sustain 1 runner-up (spec 15%, confound 4.0%) has more FP
margin but less detection; the pre-declared selection metric (max spec-≤56d
under the point-estimate gates, leaderboard tiebreaks) picks the sustain-3
config. Campaign closed.

## Campaign conclusion (CHECKPOINT 3 input — final, 2026-07-07 follow-up run)

| Detector (best FP-gated config, tune profile) | spec ≤56d | ever detected | median d | stable T2 | confound T2 |
|---|---|---|---|---|---|
| oracle-bound-v1 (ceiling, true parameters) | **89%** | 100% | 42.5 | 1.0% | 2.0% |
| **drift-detector-v2 (v2.1 + iters 6–8, FROZEN)** | **17%** | 47% | 70 | 1.3% | 6.0% |
| drift-detector-v2 (iteration 4, pre-calibration-fix) | 12% | 31% | 61 | 2.0% | 6.0% |
| drift-detector-v1 (retuned, either gate structure) | 5% | 16% | 85 | 1.7% | 4.0% |
| stub-zscore-v0 | 0% | 0% | n/a | 0.0% | 5.0% |

1. **Chosen detector: drift-detector-v2** with baseline 42d, k 0.6, h_feature 12,
   h_composite 12, tier2_min_groups 3, tier2_sustain_days 3 (frozen into
   `api/config/detection.yaml` at Checkpoint 3; see
   `tasks/m3-checkpoint3-freeze.md` for hashes and the pre-registration note).
2. Every structural lever the oracle analysis identified is now implemented:
   whitening, group-pooled detect-then-fuse, direction correction, winsorizing,
   regularized reference SDs (v2.1), common-mode rejection of groups AND
   composite (iters 6–7), domain-AND gate with sustain (iter 8). Detection
   power at loose thresholds matches the oracle; the FP budget prices the
   frontier down to 17%.
3. **The residual 17%-vs-89% gap is per-user small-sample estimation noise**
   (β, AR coefficients, reference SDs from a 42-day window), not detector
   form: the oracle pays no estimation cost because it knows the true
   parameters. Sharper calibration would need materially longer baselines
   (contradicts the 4–6-week-onboarding product stance) or cross-user priors
   (contradicts the personal-baseline invariant). That IS the finding — it
   goes into the Phase D writeup either way the report run lands.

Anti-leakage note: every run above was `--profile tune`; the report profile
remained untouched through the entire campaign (all 8 stages, 198 combos, run
with `--no-write-reports`). The report profile is spent ONCE in Phase D, after
the Checkpoint 3 freeze.

---

## Post-Phase-D follow-up: never-detected diagnostic + iteration 9 (2026-07-07)

Triggered by the Phase D writeup's headline gap (§14a target missed: 10% vs 80%
within 56d, `tasks/m3-report-run-writeup.md`) and a follow-up question during
owner review: of the drift cohort, 41/100 (tune) are **ever** detected within
the full observation window — what explains the other 59, and is it fixable?
Both steps below are `--profile tune` only; the report profile was not touched
and nothing here has been frozen into `api/config/detection.yaml`.

### Diagnostic: why are 59/100 spec-drift users never detected?

Two candidate mechanisms were tested against instrumented per-user CUSUM
trajectories on the frozen Checkpoint-3 config (`api/scripts/diagnose_never_detected.py`,
throwaway, not part of production code):

1. **Generic per-user estimation noise** — weak realized daily evidence never
   nets positive enough against `allowance_k` to accumulate.
2. **Recovery-reset erasure** — a user's composite dips into `recovery_band`
   for `recovery_days` and gets reset before crossing threshold.

Comparing detected (n=41) vs never-detected (n=59), post-onset:

| | detected | never-detected |
|---|---|---|
| avg mean daily composite_z | **1.28** | **0.74** |
| avg reset count | 2.49 | 4.32 |
| ≥1 reset | 88% | 97% |

Bucketed by mean composite_z, detection rate rises monotonically: [<0.5]→0%
(n=12), [0.5–0.8)→10% (n=30), [0.8–1.0)→31% (n=13), [1.0–1.3)→77% (n=26),
[≥1.3]→74% (n=19). Correlations: mean_z vs ever-detected +0.60; reset count vs
ever-detected −0.39; mean_z vs reset count −0.70.

**Conclusion (high confidence): mechanism 1 (weak realized evidence) is the
dominant, primary cause.** Mechanism 2 (recovery-reset) is real and nearly
universal (88–97% of the whole cohort gets reset at least once) but is a
**downstream symptom of weak evidence, not an independent trap** — weak-evidence
users spend more time inside the recovery band (since their z rarely climbs),
so they get reset far more often and never get a long enough uninterrupted run
to reach threshold; strong-evidence users get reset about as often but escape
quickly and cross threshold afterward regardless. Implication: `recovery_band`/
`recovery_days` are not the productive lever here; `allowance_k`/`h_feature`/
`h_composite` are. (Minor side-finding: 2/59 never-detected users had zero
resets and were blocked purely by the 3-group AND-gate, not either mechanism.)

### Iteration 9 — confound gate relaxed to ≤10% (point estimate)

Owner decision: restate the confound target from "≤6% upper bound" (already
shown arithmetically unsatisfiable at n=100 in `tasks/oracle-bound-findings.md`
§4) to **≤10% point estimate**, reasoning that a confound-triggered Tier 2 in
this system is a caregiver check-in about something like an existing illness —
already softened by the Tier 2 alert copy's built-in confound disclaimer
(design doc §7a) — not a broken promise. Stable target unchanged at ≤3% point
estimate. Window and metric definitions unchanged (still ≤56d, same 6
linguistic + other metrics; no move to a 90-day target).

Grid: `allowance_k` ∈ {0.4, 0.5, 0.6} × `h_feature` ∈ {6, 8, 10, 12} ×
`h_composite` ∈ {6, 8, 10, 12} × `tier2_sustain_days` ∈ {1, 3}, `baseline_usable_days`
fixed 42, `tier2_min_groups` fixed 3 (96 combos, `api/scripts/sweep.py`, edited
in place per convention). 33/96 passed the relaxed gate (stable ≤3.0%,
confound ≤10.0%, both point estimates).

| Config | spec ≤56d | ever detected | median d | stable T2 | confound T2 |
|---|---|---|---|---|---|
| **Frozen Checkpoint 3** (k 0.6, h_f 12, h_c 12, sustain 3) | 13% | 41% | 68 | 1.0% | 5.0% |
| **Best passing** (k 0.6, h_f 8, h_c 12, sustain 1) | **33%** | **59%** | 58 | 3.0% | **10.0%** (zero margin) |
| Safer runner-up (k 0.5, h_f 10, h_c 6–12, sustain 3) | 27% | 56% | 60 | 3.0% | 9.0% |

The ever-detected ceiling moved meaningfully (41%→56–59%), confirming the
diagnostic: lowering the thresholds lets marginal-but-real evidence (the
~0.8–1.0 mean-z bucket) cross the bar that it couldn't before. The gain is
proportionally larger on spec ≤56d (2.5x) than on ever-detected (1.4x) — i.e.
mostly *faster* detection for already-eventually-detectable users, not mainly
rescue of the structurally-undetectable ones.

**Caveat, and current recommendation:** the best-passing config sits exactly
on the new 10% confound ceiling with no slack — the same "frontier sits at the
gate limit" pattern flagged repeatedly earlier in this campaign, and a real
risk of missing the gate again under report-profile sampling noise. **The
safer runner-up (k 0.5, h_feature 10, h_composite 6–12, sustain 3)** trades
~6pts of spec-detection for a full point of confound margin and is the
better-supported pick if anything from this stage gets adopted.

**Status: exploratory, not adopted.** `api/config/detection.yaml` is
unchanged; this stage is input to an owner decision, not a new freeze. Any
adoption would need its own Checkpoint-4-style freeze + pre-registration
before a new report-profile run, per the discipline established at Checkpoint 3.
