# Oracle Detectability Bound — Findings (Task A2)

Status: complete (Checkpoint 1 decision input)
Date: 2026-07-06
Plan: `tasks/plan-m3-detection-rework.md` Phase A
Profile discipline: every number below is **tune profile** (master seed 0). The report profile
was not touched. The oracle is hard-blocked from `--profile report` in both the harness and CLI.

## 1. What the oracle is

`app/synthetic/oracle_detector.py` (`oracle-bound-v1`, eval-only tooling — lives in
`app/synthetic/`, never in `app/detection/` or any production path). It consumes the generator's
true per-day hidden state (`GroundTruthDay.total_hidden_state` — the superposition of latent +
drift + illness; it never reads `drift_component`), knows the true AR(1) parameters
(φ=0.88, innovation SD 0.48), and runs a whitened one-sided CUSUM on the state innovations
`state_t − φ·state_{t−1}`. This is a fair proxy for the best any metric-fusion detector could do
in this world: perfect state recovery, perfect whitening, no measurement noise.

Thresholds were grid-swept on the tune profile (`scripts/oracle_sweep.py`: k ∈ {0, 0.1, 0.15,
0.25, 0.5} × h ∈ {2…32}) under the same false-positive gates as real-detector sweeps
(stable ever-Tier2 ≤ 2%, confound ≤ 6%). Winner, frozen as code defaults:
**k = 0.1, h = 24.0** → stable FP 0/100 (CI95 0.0–3.7%), confound 2/50 (4.0%, CI95 1.1–13.5%).

Archived report: `api/reports/eval_tune_oracle-bound-v1_20260706T155433_*.json`
(world_config_hash `4607507738a6`).

## 2. Headline result: the §14a targets are infeasible in this world for ANY detector

Design doc §14a drift-cohort target: drift ramps to **~1–1.5σ over 6–8 weeks**, detected at
**Tier 2 within 4–6 weeks (28–42d) of onset**; MDD threshold 80% within 56d.

At those magnitudes the oracle — with information no real detector will ever have — reaches:

| magnitude (state σ) | oracle ≤42d | oracle ≤56d | oracle ever-detected | median days (of detected) |
|---|---|---|---|---|
| 0.50 | 0.0% [0.0–7.1] | 0.0% [0.0–7.1] | 3/50 | 77 |
| 0.75 | 0.0% [0.0–7.1] | 2.0% [0.4–10.5] | 10/50 | 77 |
| 1.00 | 0.0% [0.0–7.1] | 4.0% [1.1–13.5] | 16/50 | 73.5 |
| 1.25 | 0.0% [0.0–7.1] | 10.0% [4.3–21.4] | 22/50 | 69 |
| **1.50 (spec)** | **4.0% [1.1–13.5]** | **16.0% [8.3–28.5]** | 31/50 | 70 |
| 2.00 | 10.0% [4.3–21.4] | 40.0% [27.6–53.8] | 46/50 | 58.5 |
| 5.00 (current headline cohort) | 84.0% [71.5–91.7] | 100.0% [92.9–100.0] | 50/50 | 35 |

(n=50 per magnitude, drift-only cohorts, Wilson 95% CIs. Sweep table from
`scripts/oracle_sweep.py`; 5.0σ row cross-checked by the archived harness run, which uses the
main-cohort user indices: 80% ≤42d [67.0–88.8], median 37 — same picture within CI noise.)

**The ceiling at spec magnitude is 16% within 56d against an 80% target.** The upper CI bound
(28.5%) is still miles under the target. This closes the question the root-cause analysis left
open (`tasks/m3-root-cause-findings.md` §2-R2): "cliff not slope" is a property of the world's
signal geometry — spec-level drift enters the same AR(0.88) channel as the sticky latent noise
and cannot be separated from ordinary excursions inside 42–56 days at a sane false-alarm budget.
No detector v2 can fix this; only a Checkpoint 1 decision on the world/targets can.

## 3. Side-by-side: oracle vs v1 vs stub (tune profile, world 4607507738a6)

MDD sweep, % detected within 56d (n=50 each):

| magnitude (state σ) | oracle-bound-v1 | drift-detector-v1 | stub-zscore-v0 |
|---|---|---|---|
| 0.50 | 0.0% [0.0–7.1] | 4.0% [1.1–13.5] | 2.0% [0.4–10.5] |
| 0.75 | 2.0% [0.4–10.5] | 4.0% [1.1–13.5] | 2.0% [0.4–10.5] |
| 1.00 | 4.0% [1.1–13.5] | 4.0% [1.1–13.5] | 2.0% [0.4–10.5] |
| 1.25 | 10.0% [4.3–21.4] | 4.0% [1.1–13.5] | 4.0% [1.1–13.5] |
| 1.50 | 16.0% [8.3–28.5] | 6.0% [2.1–16.2] | 6.0% [2.1–16.2] |
| 2.00 | 40.0% [27.6–53.8] | 8.0% [3.2–18.8] | 10.0% [4.3–21.4] |

(v1 rows above the oracle's at 0.5–1.0σ are CI-overlapping noise — all three detectors are at
the floor there. Oracle harness-run MDD values, drift-only user indices: 0/50, 1/50, 2/50, 5/50,
8/50, 20/50 — identical to the sweep table.)

Main drift cohort (magnitude 5.0σ, n=50) and false positives:

| metric | oracle-bound-v1 | drift-detector-v1 | stub-zscore-v0 |
|---|---|---|---|
| detected ever | 50/50 (100% [92.9–100]) | 46/50 (92% [81.2–96.8]) | 47/50 (94% [83.8–97.9]) |
| median days from onset | 37 | 56 | 45 |
| p90 days | 45 | 77 | 77 |
| detected ≤42d | 40/50 (80% [67.0–88.8]) | 8/50 (16% [8.3–28.5]) | 19/50 (38% [25.9–51.8]) |
| stable ever-Tier2 | 0/100 [0.0–3.7] | 0/100 [0.0–3.7] | 0/100 [0.0–3.7] |
| confound ever-Tier2 | 2/50 (4% [1.1–13.5]) | 0/50 [0.0–7.1] | 3/50 (6% [2.1–16.2]) |

Two secondary observations:

1. **Even at blatant 5.0σ drift, v1 sits far below the ceiling** (16% vs 80% within 42d; median
   56 vs 37 days). Detector-form headroom is real (whitening, direction-correction — findings
   §2-R3), which supports building detector v2 in Phase C *after* the world restructure.
2. **The oracle leaks 2/50 confound false alarms** — illness is a +3.5σ bump on the *same*
   channel as drift, so even perfect state recovery confuses a long illness with early drift.
   Only domain structure (Phase B multi-latent world) can give any detector a way to tell them
   apart other than waiting out the recovery.

## 4. Note on CI targets at current cohort sizes (from A1)

With n=100 stable users, a perfect 0/100 run has Wilson upper bound 3.7% — the proposed
"upper 95% bound < 3%" restatement of the zero-Tier-2 target is **unsatisfiable at n=100**
(needs ~0/300). Cohort sizes must be decided at Checkpoint 1 / before Phase D (plan open
decision #5), never after seeing report-profile results. Console output currently prints the
< 3% (stable) / < 6% (confound) wording as placeholders pending that decision.

## 5. Checkpoint 1 input (owner decision required)

The oracle misses the targets at spec magnitude → per the plan, exactly these options:

- **(a) Recalibrate latent stickiness** (`ar_coefficient` / `innovation_sd`) with a
  literature/plausibility justification — argue the current "tired-week process with SD
  comparable to a permanent clinical decline and ~8-day persistence" overstates reality
  (world-first argument, not detector convenience). This raises the ceiling at 1–1.5σ.
- **(b) Restate the §14a targets** — e.g. "Tier 2 within 8–10 weeks at 1.5σ" or
  "within 42d at 2σ", keeping the world as-is.
- (a)+(b) in some mix is also coherent (mild recalibration + modest target restatement).

Either way the decision gets recorded in design doc §14a and in `tasks/`, and Phase B
(multi-latent restructure + linguistic group) proceeds on top of it.

## 5a. CHECKPOINT 2 RE-MEASURE (2026-07-07, multi-latent world)

After the Phase B restructure (factor model, drift → motor+linguistic domains, linguistic group,
motor-excursion confound, cohorts 300/100/100, spec-magnitude headline cohort), the oracle was
re-swept on the tune profile with TWO decision rules:

- `matched_filter` — one CUSUM on the drift-direction-weighted sum of domain innovations
  (magnitude-optimal). Best FP-gated result at spec 1.5σ: **71% ≤56d [61.5–79.0]** (k=0.1, h=32).
  Its binding constraint is the motor-excursion confound: a single-domain step drives the
  weighted statistic, forcing h up.
- `all_domains` — one whitened CUSUM per drift-loaded domain; Tier 2 only when ALL alarm. This is
  the bound for the multi-signal detector class the product actually ships, and the excursion
  cannot reach it (it never touches the linguistic channel).

Winner: **all_domains, k=0.25, h=8.0** (frozen as code defaults):

| magnitude (state σ) | ≤42d | ≤56d | ever | median d | p90 d |
|---|---|---|---|---|---|
| 0.50 | 2% [0.6–7.0] | 9% [4.8–16.2] | 36/100 | 72 | 93 |
| 0.75 | 7% [3.4–13.7] | 25% [17.5–34.3] | 70/100 | 66.5 | 88 |
| 1.00 | 21% [14.2–30.0] | 46% [36.6–55.7] | 90/100 | 56 | 79 |
| 1.25 | 31% [22.8–40.6] | 66% [56.3–74.5] | 97/100 | 49 | 70 |
| **1.50 (spec)** | **50% [40.4–59.6]** | **89% [81.4–93.7]** | 100/100 | 42.5 | 57 |
| 2.00 | 83% [74.5–89.1] | 98% [93.0–99.4] | 100/100 | 34 | 47 |

FP at winner: stable 3/300 (1.0%, CI95 0.3–2.9% — restated target "< 3% upper bound" satisfied),
confound 2/100 (2.0%).

**Conclusion: the §14a targets STAND on the restructured world.** The ceiling at spec magnitude
(89% ≤56d, CI lower bound 81.4%) clears the 80%-within-56d bar, and the world's own structure
rewards exactly the domain-aware multi-signal detection the product hypothesis claims — the
AND-rule beats the magnitude-optimal filter *because* the confounds are common-mode or
single-domain. Phase C's job is to close the gap between drift-detector-v1 (untuned on this
world: 15/100 detected at spec) and this ceiling.

## 6. CHECKPOINT 1 DECISION (owner, 2026-07-07)

1. **Targets stand for now; recalibration happens through the Phase B factor model.** Drift moves
   to motor+linguistic domain latents whose wobble is smaller and shorter-lived than the global
   tired-week channel — a world-first realism argument (domain-structured decline per §5
   literature), not detector convenience. The oracle is re-run on the new world at Checkpoint 2;
   the §14a targets are restated only if the ceiling is STILL below 80%-within-56d at spec
   magnitude. No standalone change to the global latent's `ar_coefficient`/`innovation_sd`
   outside the factor-model restructure.
2. **Report cohort sizes grow to stable 300 / confound 100 / drift 100** (from 100/50/50), making
   the CI-bound restatements satisfiable: 0/300 stable → Wilson upper 1.3% (< 3% target);
   0/100 confound → 3.7% (< 6% target); drift n=100 halves detection-rate CI width. Decided now,
   before Phase D, per the pre-registration discipline. Zero-Tier-2 targets are restated as
   Wilson upper-bound targets: stable < 3%, confound < 6% (matching the sweep gates).
   Phase C sweeps may shrink cohorts via `--set world.cohorts.*` overrides for coarse grids, but
   candidate configs are confirmed at full size on the tune profile.
