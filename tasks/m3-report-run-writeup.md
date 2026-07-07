# M3 Rework — Phase D Report-Profile Run (the one pre-registered run)

Date: 2026-07-07
Pre-registration: `tasks/m3-checkpoint3-freeze.md` (written BEFORE this run).
World: `fcc8bd2d7891` (frozen at Checkpoint 2). Detection config: `73dd0c27975b`
(sha256 `a6314398…`, frozen at Checkpoint 3). Detector: `drift-detector-v2`.
Report JSONs: `api/reports/eval_report_drift-detector-v2_20260706T190935_*.json`,
`api/reports/eval_report_stub-zscore-v0_20260706T190944_*.json`.
Cohorts: stable 300 / drift 100 / confound 100, report master seed (held out —
this is the first and only time these users were ever evaluated).

## Results vs targets (all Wilson 95% CIs)

| Metric (report profile) | drift-detector-v2 | stub-zscore-v0 | §14a target | Verdict |
|---|---|---|---|---|
| Stable ever-Tier2 | 2/300 (0.7%, [0.2–2.4]) | 0/300 (0%, [0–1.3]) | upper bound < 3% | **MET** |
| Stable Tier1+ user-weeks | 2.3% | 1.2% | < 5% | **MET** |
| Confound ever-Tier2 | 4/100 (4.0%, [1.6–9.8]) | 1/100 | upper bound < 6% | point ≤ 6% met; **upper-bound target MISSED** |
| Spec drift (1.5σ) detected ≤56d | 10/100 (10.0%, [5.5–17.4]) | 1/100 (1.0%, [0.2–5.4]) | 80% within 56d | **MISSED** (pre-registered expectation ~13%) |
| Spec drift detected ever | 39/100 (39.0%, [30.0–48.8]) | 3/100 (3.0%, [1.0–8.5]) | — | — |
| Median days from onset (detected) | 55 | 4 (n=3, noise coincidences) | 28–42d | **MISSED** |
| 2.0σ drift detected ≤56d | 22/100 (22.0%, [15.0–31.1]) | 1/100 | — | — |

Significance (Fisher exact, two-sided, v2 vs stub on identical report users):

- Detected ever: 39/100 vs 3/100 → **p ≈ 1.0e-10**
- Spec ≤56d: 10/100 vs 1/100 → **p ≈ 0.0097**

The M3 evaluation finding that motivated this rework — "v1 does not
significantly beat the naive z-score stub" — is closed: the shipped detector
now beats the stub decisively on held-out data, on a world where the stub's
magnitude-only strategy is structurally blind (its 3 "detections" at median
day 4 are onset-coincident noise alarms, not drift detection).

## Tune → report consistency

| Metric | Tune (frozen config) | Report | Gap |
|---|---|---|---|
| Stable ever-Tier2 | 1.0% | 0.7% | inside CI |
| Confound ever-Tier2 | 5.0% | 4.0% | inside CI |
| Spec ≤56d | 13.0% [7.8–21.0] | 10.0% [5.5–17.4] | inside CI |
| Ever detected | 41% | 39% | inside CI |

The slice-6 era "tune-report gap" does not reappear once every rate carries a
CI and selection stops chasing point-estimate noise.

## Honest interpretation

1. **What was established.** On a synthetic world whose structure encodes the
   product hypothesis (domain-structured decline, common-mode confounds),
   a domain-aware multi-signal detector (whitened, group-pooled,
   common-mode-rejected, AND-gated) detects sustained subtle drift that both a
   naive magnitude detector (0–3%) and the v1 Mahalanobis/CUSUM design (5% on
   tune) cannot, at family-alert false-positive rates compatible with the
   product's "don't cry wolf" invariants (stable upper bound 2.4% < 3%).
2. **What was not met.** The §14a headline target — 80% of spec-magnitude
   (1.5σ over 6–8 weeks) drift detected within 56 days — is missed by a wide,
   pre-registered margin (10%, upper CI 17.4%). The 4–6-week detection-latency
   target is likewise missed (median 55d among detected).
3. **Why, precisely.** The measured oracle ceiling on this world is 89% ≤56d
   [81.4–93.7] — for a detector that knows the true generative parameters.
   The campaign showed v2 reaches oracle-level detection power at loose
   thresholds; the 10%-vs-89% gap is the price of estimating per-user
   whitening/rejection/reference parameters from a 42-day baseline under the
   false-positive budget. Closing it would require longer baselines
   (contradicts onboarding stance), cross-user priors (contradicts the
   personal-baseline invariant), or restated targets (owner decision,
   deliberately NOT taken unilaterally in this run).
4. **What synthetic evaluation can and cannot establish (§14a language).**
   These numbers characterize detector behavior on a synthetic world built
   from literature-anchored constants; they are engineering evidence about
   detector structure and false-alarm discipline, not clinical sensitivity or
   specificity claims about real cognitive decline. The world was frozen
   before tuning and the report cohort was evaluated exactly once.

## Recommended owner follow-ups (not acted on; would need new pre-registration)

- Decide whether §14a targets are restated (e.g. "X% at 1.5σ within 8–10
  weeks" and/or headline at 2σ) now that a measured estimation-cost frontier
  exists, or whether M4+ pursues longer/rolling baselines.
- The confound upper-bound target (< 6% at n=100) is arithmetically brutal:
  it requires ≤ 1/100 events. Either grow the confound cohort (n=300 → 4/300
  would pass) or restate the bound; decide before any future report run.
