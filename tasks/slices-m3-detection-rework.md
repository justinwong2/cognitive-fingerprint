# Slices: M3 Detection Rework

Plan: `tasks/plan-m3-detection-rework.md` (read it first — hard rules + file map there).
Rule zero: all tuning on `--profile tune`; report profile runs ONCE, in D1.

> **Status (2026-07-07, second run): ALL PHASES COMPLETE.** v2.1 calibration fix +
> iterations 6–8 executed, Checkpoint 3 frozen (`tasks/m3-checkpoint3-freeze.md`),
> Phase D report run spent and written up (`tasks/m3-report-run-writeup.md`).
> Read order: report writeup → checkpoint-3 freeze → `tasks/m3-rework-tuning-campaign.md`
> (8 stages) → `tasks/oracle-bound-findings.md` §5a/§6 → `tasks/m3-checkpoint2-freeze.md`.

## Phase A — Measurement first

- [x] **A1** Wilson CIs in `api/app/synthetic/metrics.py` + counts in report JSON + console table
      - [x] `wilson_interval()` helper + unit tests (1/100, 2/50, 0/50 known values)
      - [x] CI bounds on `pct_users_ever_tier2`, `detection_rate_pct`, `pct_detected_within_42d`
      - [x] `format_console_table` + `EvaluationReport.to_dict` show counts + bounds
      - [x] `scripts/summarize_reports.py` still renders
- [x] **A2** Oracle detectability bound
      - [x] `OracleDetector` in `api/app/synthetic/` (whitened CUSUM on `GroundTruthDay.total_hidden_state`; never reads `drift_component`)
      - [x] Factory plumbing: `_build_detector_factory` passes `GeneratedUser` to factories; v1/stub ignore it
      - [x] `"oracle"` in `DetectorChoice` + `--detector` choices; hard-block `--detector oracle --profile report`
      - [x] Tune-profile runs: main magnitude + MDD sweep magnitudes + stable/confound FP (`scripts/oracle_sweep.py`; winner k=0.1, h=24 frozen as code defaults)
      - [x] Write `tasks/oracle-bound-findings.md` (oracle vs v1 vs stub table, with CIs)
- [x] **CHECKPOINT 1** — owner decision: targets feasible? If not: recalibrate latent stickiness (world-first justification) or restate §14a targets. Document the decision. **Finding: oracle misses targets at spec magnitude (16% ≤56d vs 80% target). DECIDED 2026-07-07: (1) targets stand; recalibration via Phase B factor model, oracle re-run at Checkpoint 2, restate only if still infeasible; (2) report cohorts grow to stable 300 / confound 100 / drift 100; zero-Tier2 targets restated as Wilson upper bounds (stable <3%, confound <6%). See `tasks/oracle-bound-findings.md` §6.**

## Phase B — Multi-latent world + linguistic group

- [x] **B1** Config schema + constants freeze
      - [x] `latent_states` factor model (global/motor/linguistic) + per-group weights in `config.py`
      - [x] σ unit convention decided + documented (YAML header + MDD axis): hidden-state units; day_state variance kept ≈1.0 so the ≈1.42× total-SD conversion matches the old world
      - [x] `linguistic:` 6-metric block in `default.yaml` (starting values: findings §4.2), source tags resolved
      - [x] Drift cohort `magnitude_sigma` set to spec (1.5) per Checkpoint 1; 5.0 kept as documented override only (and pinned in seed-demo drift scenario)
- [x] **B2** Generator implements factor model in `world.py`
      - [x] 3 AR(1) latents per user; drift → motor+linguistic (per-user jitter); illness → global; holiday unchanged; outliers stay whole-day post-weighting shocks (constant parity)
      - [x] `mattr`, `semantic_coherence_global` added to `_UNIT_INTERVAL_METRICS`
      - [x] Tests: within>cross domain correlation; drift domain signature (usage drift-blind); illness common-mode + recovery
- [x] **B3** Detection consumes linguistic
      - [x] 6 direction rows + `feature_groups.linguistic.counts_toward_multisignal: true` in `detection.yaml` (rows: 24)
      - [x] Linguistic-counts-toward-gate test added (tiers fixture extension); packaged-YAML coverage test
      - [x] End-to-end tune run executes (untuned: 15/100 detected at spec — retune is Phase C)
- [x] **B4** Single-domain confound that fools naive detectors (`motor_excursion` ConfoundKind, own rules, 3-way cohort split, tests)
- [x] **CHECKPOINT 2** — constants frozen with source tags + world config hash recorded BEFORE any tuning (`tasks/m3-checkpoint2-freeze.md`, world `fcc8bd2d7891…`). **Oracle re-measure: ceiling now 89% ≤56d [81.4–93.7] at spec 1.5σ (all_domains rule, k=0.25, h=8) — §14a targets STAND; see `tasks/oracle-bound-findings.md` §5a.**

## Phase C — Retune; v2 only if headroom

- [x] **C1** Tuning campaign on new world (tune profile): v1 stage-1 (48 combos) + stage-2 domain-AND gate (12 combos). **Result: retuned v1 caps at 5% spec-≤56d vs 89% ceiling → C2 condition met.** Campaign doc: `tasks/m3-rework-tuning-campaign.md`; stub/oracle reference points included.
- [x] **C2** `drift-detector-v2` built (`api/app/detection/detector_v2.py`, `--detector drift-v2`, swept via `scripts/sweep.py --detector drift-v2`): whitened AR(1)-innovation evidence, **group-pooled detect-then-fuse CUSUMs** (revision after per-feature whitening starved), direction-corrected one-sided composite, winsorize ±4; unit tests in `tests/test_detection_detector_v2.py` (6 green); 4 sweep iterations (48+48+18+24 combos). **Best FP-gated: spec 12% / ever 31% / median 61d at baseline 42d, k .75, h_feat 20, h_comp 24, min_groups 3.** v2 has oracle-level power (89% at loose thresholds); remaining gap = per-user in-sample reference-SD bias (v2.1 fix identified: df-corrected/regularized reference, split-baseline calibration).
- [x] **C2.1 (second run)** v2.1 calibration fix + iterations 6–8: regularized reference SDs (chi-square upper bound, Wilson–Hilferty), common-mode rejection of group evidence via the drift-blind usage channel (iter 6), common-mode-rejected eligible-only composite (iter 7), Tier-2 sustain probe (iter 8). Campaign progression at the FP gate: 12% → 16% → 15% → 15% → **17%** spec-≤56d. Unit tests: chi-square quantile, regularized SD bound, β recovery, common-mode-shift-stays-Tier-0, domain-shift-still-alarms.
- [x] **CHECKPOINT 3** — **drift-detector-v2 chosen and frozen (2026-07-07)**: baseline 42d, k 0.6, h_feature 12, h_composite 12, min_groups 3, sustain 3, recovery band 1.5 (v2 scale, product-semantics fix — holiday dips must fully clear). `detection.yaml` sha256 `a6314398…`, harness hash `73dd0c27975b`; world unchanged (`fcc8bd2d…`). Demo/production path switched to v2 (`app/routes/demo.py`). Pre-registration note written BEFORE the report run: `tasks/m3-checkpoint3-freeze.md`.

## Phase D — One report run

- [x] **D1** Single `--profile report` run spent 2026-07-07 (drift-v2 + stub, one run each, frozen hashes). **Results: stable FP target MET (2/300, upper 2.4% < 3%); spec-≤56d target MISSED (10/100 [5.5–17.4] vs 80%); v2 beats stub with Fisher p ≈ 1e-10 (ever) / 0.0097 (spec-≤56d); tune→report gap gone (all metrics inside CIs).** Writeup: `tasks/m3-report-run-writeup.md`. Design doc §14a results table, `api/CLAUDE.md` (shipped detector, report-profile-spent note), and project memory updated.
