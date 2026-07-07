# M3 Rework — Checkpoint 3: Final Detector Freeze + Pre-registration

Date: 2026-07-07 (follow-up run; owner delegated the decision)
Plan: `tasks/plan-m3-detection-rework.md` Phase C → D gate.
Campaign evidence: `tasks/m3-rework-tuning-campaign.md` (8 stages, all tune profile).

## Decision

**Chosen detector: `drift-detector-v2`** (v2.1 calibration + iterations 6–8:
regularized reference SDs, common-mode rejection of group AND composite
evidence, domain-AND tier gate with 3-day sustain). Selection followed the
campaign's pre-declared metric — maximize spec-magnitude (1.5σ) detection
within 56 days under the false-alarm gates (stable ever-Tier2 ≤ 2%, confound
≤ 6%, point estimates) — on tune-profile evidence only. Retuned v1 caps at 5%
and the stub at 0% on this world; v2 is the only candidate.

The production/demo detection path (`app/routes/demo.py`) now constructs
`DriftDetectorV2`; the packaged `detection.yaml` thresholds live on v2's
standardized-innovation evidence scale.

## Frozen configuration

| Knob | Value |
|---|---|
| baseline.baseline_usable_days | 42 |
| cusum.allowance_k | 0.60 |
| cusum.h_feature | 12.0 |
| cusum.h_composite | 12.0 |
| tiers.tier2_min_groups | 3 |
| tiers.tier2_sustain_days | 3 |
| recovery.recovery_band | 1.50 (v2 composite scale; see note) |
| recovery.recovery_days | 7 |

Recovery-band note: 0.5 was tuned for v1's composite scale and is effectively
unreachable on v2's standardized scale (a holiday dip would leave permanent
Tier 1 residue, violating the recovered-dip invariant). 1.5 was set for
product semantics — a quiet week is achievable for recovered users, sustained
drift (clipped z 2–4) never re-enters the band — and verified on the tune
profile, NOT swept for detection. It costs ~4pt of tune spec-detection vs the
recovery-free sweep figure (13% vs 17%, well inside CI overlap) and improves
stable FP (1.0%).

## Frozen artifacts

| Artifact | Hash |
|---|---|
| `api/config/detection.yaml` (sha256) | `a6314398d65fbecb7f7cd9afabb52b486ae7d361cc9b6c34033d509aca2cd0cd` |
| detection config hash (harness short form, in report JSONs) | `73dd0c27975b` |
| `api/app/synthetic/config/default.yaml` — UNCHANGED since Checkpoint 2 | `fcc8bd2d7891…` (short form; full hash in `tasks/m3-checkpoint2-freeze.md`) |

## Tune-profile numbers for the frozen config (verification run, 2026-07-07)

Report: `api/reports/eval_tune_drift-detector-v2_20260706T190655_*.json`

- Stable ever-Tier2: 3/300 (1.0%, CI95 0.3–2.9%) — restated target (upper
  bound < 3%) satisfied on tune.
- Confound ever-Tier2: 5/100 (5.0%, CI95 2.2–11.2%) — point gate satisfied;
  the restated upper-bound target (< 6%) is NOT satisfiable at this rate/n.
- Drift cohort (spec 1.5σ): detected ever 41/100 (41%), median 68d from
  onset, ≤42d 7/100.
- MDD sweep ≤56d: 1.5σ → 13/100 (13.0%, CI95 7.8–21.0); 2.0σ → 31/100.
- Oracle ceiling context: 89% ≤56d [81.4–93.7] at spec (true parameters).

## Pre-registration statement

**The next report-profile run is the one we publish, whatever it says.**
One run of `evaluate --profile report --detector drift-v2` and one of
`--detector stub`, both at the frozen hashes above; no re-runs, no
post-run knob changes, results reported with Wilson CIs alongside the §14a
targets and the oracle ceiling. Expected honest outcome based on tune
evidence: the 80%-within-56d spec target will NOT be met (~13% expected);
the stable-cohort zero-Tier2 upper-bound target is expected to be met; the
confound bound is expected to be missed. The primary claims of the writeup
are (1) v2 ≫ v1 ≫ stub on identical worlds/gates and (2) the remaining gap
to the 89% oracle ceiling is per-user small-sample estimation cost, not
detector structure.
