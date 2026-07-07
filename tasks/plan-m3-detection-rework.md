# Plan: M3 Detection Rework (oracle bound → multi-latent world + linguistic → detector v2 → one report run)

Status: **COMPLETE — all phases executed through Phase D (2026-07-07, two runs)**
Date: 2026-07-06 (execution 2026-07-07)
Basis: `tasks/m3-root-cause-findings.md` (root-cause analysis), `tasks/m3-linguistic-group-investigation.md` (brief)
Task checklist: `tasks/slices-m3-detection-rework.md` (per-slice completion status + handoff note)

## Execution summary for the next agent (2026-07-07 run)

What happened, in order — details and numbers live in the linked docs:

1. **Phase A shipped.** Wilson CIs + counts in every rate metric (`metrics.py`,
   `harness.py`, console, report JSON). Oracle bound shipped (`--detector oracle`,
   `app/synthetic/oracle_detector.py`, tune-only, hard-blocked from report profile;
   swept by `api/scripts/oracle_sweep.py`). Old-world ceiling: 16% ≤56d at spec 1.5σ →
   targets infeasible for ANY detector (`tasks/oracle-bound-findings.md`).
2. **CHECKPOINT 1 decided (owner):** targets stand; recalibrate via the Phase B factor
   model; report cohorts grow to 300/100/100; zero-Tier2 targets restated as Wilson
   upper bounds (stable <3%, confound <6%). Recorded in design doc §14a + findings §6.
3. **Phase B shipped** (B1–B4): 3-latent factor model (global 0.88/0.48; motor+
   linguistic 0.70/0.51; weights 0.70/1.00, usage global-only → day-state variance and
   σ-conversion identical to old world), 6-metric linguistic group (24 metrics total),
   drift → motor 1.0 / linguistic 0.75 with per-user jitter, illness → global at 5.0
   (parity rescale), motor-excursion confound (3-way confound split), spec-magnitude
   1.5 headline cohort (5.0 = demo-only override, pinned in seed-demo), detection.yaml
   at 24 rows with linguistic eligible for multisignal. All tests/lint/mypy green
   (170 tests). Docs updated: synthetic-data spec, SCHEMAS.md linguistic block
   (canonical 6-metric names), api/CLAUDE.md, design doc §14a.
4. **CHECKPOINT 2 recorded:** constants frozen world-first BEFORE tuning
   (`tasks/m3-checkpoint2-freeze.md`, world hash `fcc8bd2d7891…`). Oracle re-measured
   on the new world with a second decision rule (`all_domains` per-domain AND — the
   multi-signal detector class): **ceiling 89% ≤56d [81.4–93.7] at spec → targets
   stand**; the AND rule beats the matched filter *because* confounds are common-mode
   or single-domain (findings §5a).
5. **Phase C executed** (`tasks/m3-rework-tuning-campaign.md`): stub collapsed on the
   new world (0% spec detection, 5% confound FP — as intended). Retuned v1 caps at
   **5%** spec-≤56d under the FP gates (both min_groups 2 and 3) → C2 triggered.
   `drift-detector-v2` built (`app/detection/detector_v2.py`, choice `drift-v2`):
   whitened innovations + **group-pooled detect-then-fuse CUSUMs** + direction-
   corrected one-sided composite + winsorize ±4. Four sweep iterations: v2 has
   oracle-level detection power (89% at loose thresholds) but the FP budget prices it
   down to **12%** spec-≤56d at the best gate-passing config (42-day baseline,
   k 0.75, h_feature 20, h_composite 24, tier2_min_groups 3).
6. **Binding constraint identified for v2.1:** per-user IN-SAMPLE reference-SD bias
   (~20–41 baseline innovation samples): users with underestimated pooled reference SD
   run chronically hot and cross any threshold within 160 days.
7. **Second run (same day): v2.1 + iterations 6–8 executed.** Regularized reference
   SDs (one-sided chi-square upper bound, Wilson–Hilferty; 12% → 16%), common-mode
   rejection of group evidence against the drift-blind usage channel (iter 6; FP mass
   collapsed, composite became binding), common-mode-rejected eligible-only composite
   (iter 7; frontier moved to group evidence), Tier-2 sustain-3 probe (iter 8; best
   FP-gated **17%** spec-≤56d). Residual 17%-vs-89% gap diagnosed as per-user
   small-sample estimation cost — no detector-form lever left.
8. **CHECKPOINT 3 executed (owner-delegated):** drift-detector-v2 frozen into
   `detection.yaml` (baseline 42d, k 0.6, h 12/12, min_groups 3, sustain 3, recovery
   band 1.5 on v2's scale — product-semantics fix verified on tune). Demo/production
   path switched to v2. Hashes + pre-registration: `tasks/m3-checkpoint3-freeze.md`.
9. **Phase D executed — the report profile is now SPENT (one run, 2026-07-07):**
   stable FP target MET (2/300, upper bound 2.4% < 3%); spec-≤56d target MISSED
   (10/100 [5.5–17.4] vs 80%); confound point gate met, upper-bound target missed
   (4/100); v2 beats stub at Fisher p ≈ 1e-10 (ever) / 0.0097 (spec-≤56d); no
   tune→report gap. Full analysis + owner follow-ups:
   `tasks/m3-report-run-writeup.md`. Any future report run needs a new
   pre-registration decision.

## 0. Context for a fresh agent (read this first)

Read order: this file → `tasks/m3-root-cause-findings.md` → `api/CLAUDE.md` →
`docs/specs/2026-07-06-detection-engine.md` and `docs/specs/2026-07-05-synthetic-data.md` →
design doc §14a/§16.

The one-paragraph situation: the M3 drift detector (`drift-detector-v1`) misses the design-doc
targets on subtle drift and ties a naive z-score stub. Root cause is the **synthetic world**, not
detector thresholds (exhausted): all 18 metrics load on ONE shared AR(0.88) latent scalar and
drift is injected into that same scalar, so (a) the world is effectively one-dimensional — a
mean-of-z stub is near-optimal and v1's Mahalanobis/direction/multi-group machinery has nothing to
exploit — and (b) at the design-spec drift magnitude (~1–1.5σ, §14a) the signal is plausibly below
what ANY detector can catch within 42 days in this world. Secondary detector-form defects exist
(in-sample composite reference, undirectional Mahalanobis, no winsorization, CUSUM k mis-suited to
slow ramps). The tune→report "gap" was sampling noise (no CIs computed anywhere).

The fix sequence, in dependency order (each phase gates the next):

```
Phase A  Measure the ceiling first: Wilson CIs + oracle detectability bound
   │           (cheap; proves whether targets are even feasible in this world)
   ▼  CHECKPOINT 1 (owner decision: targets vs world calibration)
Phase B  World restructure: multi-latent factor model + linguistic group
   │           + spec-magnitude drift cohort + harder confound
   ▼  CHECKPOINT 2 (constants frozen with source tags BEFORE any tuning)
Phase C  Retune v1 on tune profile; build detector v2 only if oracle shows headroom
   ▼  CHECKPOINT 3 (pick final detector; freeze config)
Phase D  ONE report-profile run; write up honestly; update docs + memory
```

### Hard rules (violating these invalidates the evaluation)

1. **Anti-leakage:** never grid-search or iterate against `--profile report`. All tuning on
   `--profile tune`. The report profile is run ONCE, at the end (Phase D). `scripts/sweep.py`
   already warns; the discipline is yours.
2. **World-first:** every generator constant (linguistic means/SDs/loadings, latent AR params,
   drift magnitudes) is chosen from literature/plausibility and tagged
   (`# source_tag: researched|design-doc|assumed`) BEFORE any detector is run against it. Never
   adjust a world constant because a detector metric improved/worsened.
3. Seeds are code-owned (`PROFILE_MASTER_SEEDS = {"tune": 0, "report": 10000}`,
   `harness.py:37`); `overrides.py` rejects seed overrides. Do not touch.
4. Non-goals: no desktop/on-device linguistic capture (M6; zero effect on these metrics — the
   generator is pure number-space, no text, no embedder); no population-norm scoring; no raw-text
   fields anywhere (`PROHIBITED_RAW_FIELDS`, `api/app/routes/daily_features.py:20-30` — metric
   names must not contain `text`, `raw_text`, `window_title`, `document_name`).

### Key file map (verified 2026-07-06)

| Path | What it is | Facts you'll need |
|---|---|---|
| `api/app/synthetic/world.py` | Generator | `GroundTruthDay` (lines ~51–63: `base_hidden_state`, `drift_component`, `illness_component`, `total_hidden_state`, `present`, `usable_day`) and `GeneratedUser.ground_truth` (~line 82) **already expose per-day truth** — the oracle needs no world changes. Metric-name hooks: `_INTEGER_METRICS`, `_UNIT_INTERVAL_METRICS`, `_LOW_USAGE_METRICS` (~lines 31–37). Value model: `value = baseline·weekday_mult + loading·noise_sd·day_state + N(0, noise_sd)`; `day_state = latent(AR φ=0.88, innov 0.48) + drift + illness + outlier`. |
| `api/app/synthetic/config.py` | Pydantic world config | `SyntheticConfig.feature_groups: dict[str, dict[str, MetricConstants]]` — group list is data-driven. `LatentStateConfig` (~135–142) is what Phase B replaces. Docstring forbids seeds in YAML. |
| `api/app/synthetic/config/default.yaml` | World constants | `latent_state` (67–70), `drift` (27–33, `magnitude_sigma: 5.0` — violates §14a spec of ~1–1.5σ), confounds (39–51), stub config (56–62), 18 metrics under `feature_groups`. |
| `api/app/synthetic/harness.py` | Eval harness | `_build_detector_factory` (79–99, hardcoded `{"drift","stub"}` branch), `DetectorChoice` literal (35), `run_evaluation` (203), `_run_mdd_sweep` (167, magnitudes `(0.5,0.75,1.0,1.25,1.5,2.0)`, 80%-within-56d), `_time_to_detection_by_date` (116, measures from `drift_onset_date`), `EvaluationReport` (50, records config hashes + overrides). |
| `api/app/synthetic/metrics.py` | Metric math | `summarize_time_to_detection`, `pct_users_ever_at_tier`, `pct_user_weeks_at_or_above_tier`, `derive_minimum_detectable_drift`. **No CIs anywhere** — Phase A adds them. |
| `api/app/synthetic/stub_detector.py` | Naive baseline | mean |z| over all metrics, diagonal 21-day baseline, 7-day rolling mean, thresholds 1.5/2.5 sustained 3/5d. Generic over groups (picks up linguistic automatically). |
| `api/app/synthetic/__main__.py` | CLI | `--detector {drift,stub}` (~48–53). |
| `api/app/detection/` | Detector v1 | `types.py` (`Detector` protocol: `name`, `start_user()`, `observe_day(day)→TierState` — clean seam for new detectors), `baseline.py` (21-day freeze, shrinkage 0.90, **in-sample composite reference** ~134–137), `scoring.py` (**Mahalanobis on raw `row−means`, not direction-corrected**, ~89–92), `cusum.py` (one-sided, k=0.5), `tiers.py` (Tier2 = composite alarm + ≥`tier2_min_groups` eligible groups each with ≥`group_alarm_min_metrics` alarmed metrics; usage excluded via `counts_toward_multisignal: false`), `detector.py`. Fully config-driven over groups. |
| `api/config/detection.yaml` | Detection config | Frozen slice-6 values: shrinkage 0.90, k 0.50, h_feature 85, h_composite 250, sustains 1/1, `tier2_min_groups: 2`, `group_alarm_min_metrics: 2`, recovery band 0.5 / 7 days. 18 direction rows. |
| `api/scripts/sweep.py` | Grid search (tune only) | Gate constants `MAX_STABLE_EVER_TIER2_PCT=2.0`, `MAX_CONFOUND_EVER_TIER2_PCT=6.0`. |
| `api/scripts/summarize_reports.py` | Report dashboard | → `reports/summary.html`. |
| `api/tests/` | Tests | `test_detection_tiers.py` hardcodes `{"keystroke","mouse","usage"}` (must update in B4); world correlation tests `test_shared_hidden_state_creates_cross_metric_correlation`, `test_drift_moves_multiple_correlated_features_by_different_amounts` (must update in B2); `test_synthetic_harness.py:167` guards seed namespaces. |

### Commands

```bash
cd api
uv sync --extra dev                                             # once
uv run pytest -q                                                # tests
uv run ruff check app tests && uv run mypy app                  # lint + types
uv run python -m app.synthetic evaluate --profile tune          # eval (tune)
uv run python -m app.synthetic evaluate --profile tune --detector stub
uv run python scripts/sweep.py --profile tune ...               # grid search
bash ../scripts/check.sh --skip-install                         # full gate from repo root
```

---

## Phase A — Measurement first (CIs + oracle bound)

Goal: know the world's detectability ceiling and put error bars on every headline number BEFORE
touching the world or detector. Both slices are independent of each other.

### Task A1 — Wilson confidence intervals in eval metrics

Vertical slice: `metrics.py` → `harness.py` report/console → JSON report → tests.

- Add a small `wilson_interval(successes, n, confidence=0.95)` helper to
  `api/app/synthetic/metrics.py` (no scipy needed; closed-form Wilson score).
- Attach `[lo, hi]` bounds to: `pct_users_ever_tier2` (stable + confound cohorts),
  `detection_rate_pct`, `pct_detected_within_42d`. Include raw numerator/denominator counts in the
  report dict (currently only percentages are stored).
- Surface bounds in `format_console_table` and `EvaluationReport.to_dict` (report JSON).
- Restate targets in the console output: "stable ever-Tier2 target 0" becomes
  "target: upper 95% bound < 3%" (exact wording — owner preference may differ; flag at
  Checkpoint 1). Do NOT change sweep gate constants in this task.

Acceptance criteria:
- Report JSON for a tune run contains counts + CI bounds for every rate metric.
- Unit tests: known-value Wilson checks (e.g. 1/100 → ≈[0.2%, 5.4%]; 2/50 → ≈[1.1%, 13.5%];
  0/50 → [0%, ≈7.1%]).
- `summarize_reports.py` still renders (extend or tolerate new fields).

Verification: `uv run pytest -q`, then one tune-profile run and eyeball the console table.

### Task A2 — Oracle detectability bound (`--detector oracle`)

Vertical slice: new oracle detector → harness factory plumbing → CLI → one tune-profile run at
main + MDD magnitudes → short findings note.

Design (recommended):
- The bound to compute: best possible detection given the **true hidden scalar**. World already
  emits it — `GroundTruthDay.total_hidden_state` per calendar day on `GeneratedUser.ground_truth`.
  The oracle must NOT read `drift_component` directly (that would be trivially 100%); it sees the
  same superposition of latent+drift+illness an ideal metric-fusion detector could at best recover.
- Implementation: an `OracleDetector` in `api/app/synthetic/` (it is eval-only tooling — keep it
  out of `app/detection/`, and out of any production path). It knows the true AR parameters
  (φ=0.88, innovation 0.48 from world config) and runs a whitened one-sided CUSUM on innovations
  `state_t − φ·state_{t-1}`, with its own small threshold grid swept ON THE TUNE PROFILE to match
  the stable-cohort FP budget (upper CI bound from A1). That is a fair "optimal detector" proxy.
- Plumbing: the `Detector` protocol only sees `DailyFeatureVectorRequest`, so the harness must
  hand the oracle its per-user truth. Smallest change: give `_build_detector_factory` /
  `_stream_timeline` access to the `GeneratedUser` (factory signature becomes
  `factory(user: GeneratedUser)`; `DriftDetector`/stub ignore it). Add `"oracle"` to
  `DetectorChoice` + CLI choices. Guard: refuse `--detector oracle --profile report` (the oracle
  never runs on report; it's a tune-side analysis tool).
- Runs: main drift cohort magnitude + each MDD magnitude (0.5–2.0) + stable/confound FP, tune
  profile only.

Acceptance criteria:
- `uv run python -m app.synthetic evaluate --profile tune --detector oracle` produces a report.
- A table in a new `tasks/oracle-bound-findings.md`: per magnitude → oracle detection % within
  42d/56d + median days, side by side with v1 and stub numbers (tune profile), all with CIs.
- Test: oracle on a drift user with huge magnitude detects; oracle respects the report-profile
  guard; factory plumbing doesn't change v1/stub behavior (existing harness tests stay green).

### CHECKPOINT 1 (owner decision — do not proceed past this without it)

Present: oracle curves vs targets. Exactly one of these holds:
- **Oracle comfortably beats targets at ~1.5σ** → the world's ceiling is fine; detector structure
  is the binding constraint; proceed to Phase B (world still needs restructure for realism +
  linguistic, but targets stand).
- **Oracle misses targets at ~1.5σ** → targets are infeasible in this world for any detector.
  Owner picks: (a) recalibrate latent stickiness (`ar_coefficient`/`innovation_sd`) with a
  literature/plausibility justification (world-first — argue realism, not detector convenience),
  and/or (b) restate the §14a targets (e.g. 8–10 weeks at 1.5σ, or 42 days at 2σ). Record the
  decision in the design doc §14a and in `tasks/`.

---

## Phase B — World restructure: multi-latent factor model + linguistic group

Goal: replace the single shared latent with a small factor model so drift is domain-structured
while confounds are common-mode — the structure the product hypothesis claims reality has, and the
only thing that lets ANY multi-signal detector beat mean-of-z. The linguistic group rides in as
part of the same change (it needs its own domain latent to add information — quantified in
findings §3.3: on the current world it adds ~6% precision on a non-bottleneck quantity, i.e.
nothing).

Target structure (constants illustrative until B1 freezes them with source tags):

```
global_state      AR(1)  — common-mode "energy/tiredness"; illness + outliers load here
motor_state       AR(1)  — keystroke + mouse domain
linguistic_state  AR(1)  — linguistic domain
usage             loads on global only

metric day_state = w_global(group)·global + w_domain(group)·domain(group)
drift             loads on motor AND linguistic domain states (NOT global),
                  with per-user jitter; e.g. 1.0 motor / 0.7–0.8 linguistic
                  (# source_tag: assumed, bounded by Vizer & Sears combined-gain)
illness           loads on global only (common-mode, recovers) — unchanged shape
holiday           presence-only — unchanged
```

### Task B1 — Config schema + frozen constants document

- Extend `api/app/synthetic/config.py`: replace `LatentStateConfig` with a `latent_states`
  factor-model config (global/motor/linguistic, each with `ar_coefficient`, `innovation_sd`,
  `initial_sd`) + per-group weight config (`w_global`, `w_domain`). Keep pydantic bounds. Decide
  and DOCUMENT the σ unit convention (recommendation from findings: define drift magnitude in
  per-metric total-daily-SD units, or keep state units but document the ≈1.42× conversion in the
  YAML header and MDD axis labels).
- Draft ALL new constants in `default.yaml` with source tags, including the full `linguistic:`
  block — the proposed 6-metric block (idea_density_per_10_words, mattr, pronoun_noun_ratio,
  mean_sentence_length_words, self_correction_rate_per_100_words, semantic_coherence_global) with
  starting values is in `tasks/m3-root-cause-findings.md` §4.2. Resolve as many `assumed` tags to
  `researched` as possible (design doc §5/§5a sources; Vizer & Sears; Nun Study).
- Set drift cohort `magnitude_sigma` to the §14a spec (~1.5 in the chosen unit convention), unless
  Checkpoint 1 restated targets. Keep a separate "blatant" 5.0 config available for demo/sanity
  (e.g. an override snippet in the YAML comments), not as the headline cohort.

Acceptance: config loads; schema tests; a constants table with source tags exists (YAML comments
are the canonical location, matching existing style). No world behavior change yet if B1 lands
alone (old path can coexist behind config until B2 — implementer's choice; small-PR discipline).

### Task B2 — Generator implements the factor model

- `world.py`: per-user draw of 3 latent AR(1) states; per-metric
  `day_state = w_global·global + w_domain·domain(group)`; drift added to motor + linguistic domain
  states with per-user loading jitter; illness → global only; outliers → global.
- Update/extend world tests:
  - within-domain correlation > cross-domain correlation on stable users (replaces
    `test_shared_hidden_state_creates_cross_metric_correlation`),
  - drift shifts keystroke+mouse+linguistic but usage only via global bleed (replaces/extends
    `test_drift_moves_multiple_correlated_features_by_different_amounts`),
  - illness moves ALL groups (common-mode) and fully recovers,
  - holiday still presence-only.
- Add `mattr`, `semantic_coherence_global` to `_UNIT_INTERVAL_METRICS`. No linguistic metric is
  integer or low-usage. Confirm no metric name trips `PROHIBITED_RAW_FIELDS`.

Acceptance: all world tests green; a stable-cohort tune generation shows the intended correlation
signature (assert in tests, not by eyeball).

### Task B3 — Detection config consumes the linguistic group

- `api/config/detection.yaml`: add the 6 linguistic direction rows (exact rows in findings §4.3)
  + `feature_groups.linguistic.counts_toward_multisignal: true`. Update the "18 rows" comments
  (now 24 rows: 7+7+4+6).
- Detection core is config-driven and picks this up automatically (verified). Update
  `api/tests/test_detection_tiers.py` fixtures that hardcode `{"keystroke","mouse","usage"}`; add
  a test that linguistic counts toward the multisignal gate (mirror of the usage-exclusion test).
- Revisit `tier2_min_groups` semantics now that 3 groups are eligible (keystroke, mouse,
  linguistic): keep 2 as the default; note 3 was previously a 0%-detection cliff — re-sweep in
  Phase C, don't hand-pick now.

Acceptance: full detection test suite green; a tune-profile v1 run executes end-to-end on the new
24-metric world (numbers will be garbage until retune — that's expected; do NOT tune here).

### Task B4 (recommended, can be deferred to C if time-boxed) — a confound that fools naive detectors

- Add a third confound kind: a **single-domain excursion** (e.g. "hand injury / new mouse" —
  sustained motor-only shift for 2–3 weeks that recovers; or a work-crunch usage+global bump).
  Generated by its own rules, never referencing detection thresholds (§14a). This is what
  separates a direction/group-aware detector from mean-of-|z| — the stub should false-alarm on it,
  v1/v2 should not.
- Extend `ConfoundKind`, config, cohort assignment (currently `i % 2` holiday/illness — go to a
  three-way split), tests.

Acceptance: world tests for the new confound; stub vs v1 behavioral difference NOT asserted in
tests (that's an eval outcome, not a unit invariant).

### CHECKPOINT 2 — constants freeze + realism review

Before any tuning: owner reviews the constants table (source tags, unit convention, drift
magnitude), confirms the world is defended world-first. Write the freeze note (config hash) into
`tasks/`. After this point, world constants only change with a documented realism justification —
never in response to detector metrics.

---

## Phase C — Retune; detector v2 only if the oracle shows headroom

### Task C1 — Re-run the tuning campaign on the new world (tune profile only)

- `scripts/sweep.py` grid over the same knob families as slice 6 (h_feature, h_composite,
  shrinkage, allowance_k, tier2_min_groups × group_alarm_min_metrics, sustains). Re-run the oracle
  (A2) and stub on the new world for reference points.
- Produce the same style of campaign doc as `tasks/slice6-tuning-campaign.md` (grid, plateau,
  chosen config, tune-profile metrics with CIs vs stub and oracle).

Acceptance: a frozen candidate `detection.yaml` + campaign doc. Decision input for C2: the gap
between retuned-v1 and oracle on tune profile, at spec magnitude.

### Task C2 (conditional — only if v1 sits materially below the oracle) — detector v2

Build as a NEW `Detector` implementation (`drift-detector-v2`), not edits to v1 — the harness
seam is the whole-detector level (`_build_detector_factory` branch + `DetectorChoice` +
`--detector` choice). Keep v1 intact for comparison. Candidate structural fixes, in expected
value order (from findings §2-R3):

1. **Whitening:** fit AR(1) per user on baseline-window composite/feature residuals; CUSUM on
   innovations instead of raw z. Directly attacks sticky-noise accumulation; expect h to drop an
   order of magnitude.
2. **Direction-corrected one-sided composite:** accumulate only "worse-direction" deviation
   (e.g. mean of direction-corrected z clipped at 0, or one-sided Mahalanobis variant) so benign
   improvement stops burning FP budget.
3. **Out-of-sample composite reference:** leave-one-out or split-baseline reference mean/SD
   (fixes decision #10 bias; prevents reference-SD collapse to `sd_floor`).
4. **Winsorize z at ±4** before accumulation (outlier days are 2.5%/day at ±2.2 state units).

Acceptance: v2 passes the detection unit-test families (baseline freeze, tier transitions,
recovery, thin days, group gates) via injected fixture configs; tune-profile comparison table
v1-retuned vs v2 vs stub vs oracle, with CIs.

### CHECKPOINT 3 — pick the final detector, freeze everything

Owner picks v1-retuned or v2 from tune-profile evidence only. Freeze `detection.yaml` (record
config hash), freeze world config hash, write the pre-registration note: "the next report-profile
run is the one we publish, whatever it says."

---

## Phase D — The single report run + honest writeup

### Task D1 — Report run and writeup

- Run ONCE: `evaluate --profile report` for the chosen detector, and once for the stub (same
  discipline as slice 6). No re-runs; whatever it says is the result.
- Writeup (new `tasks/` doc + update `tasks/slice6-metrics-slide.md` successor): all rates with
  Wilson CIs; targets vs results; oracle ceiling context; v1/v2-vs-stub comparison and whether the
  gap is now significant (Fisher exact); explicit statement of what synthetic eval can/cannot
  establish (§14a language).
- Update docs: design doc §14a (targets/cohort magnitude if changed at Checkpoint 1; results
  table), `docs/specs/2026-07-05-synthetic-data.md` (factor model), `docs/SCHEMAS.md` +
  `docs/API.md` if the linguistic feature group appears in ingestion examples, `api/CLAUDE.md`
  (24 rows, new commands), root `CLAUDE.md` only if paths changed.
- Update project memory (`project-m3-*` files): outcome, final config hashes, whether the
  sensitivity gap closed.

Acceptance: report JSONs archived under `api/reports/`; `summarize_reports.py` dashboard renders;
`bash scripts/check.sh --skip-install` green; docs updated.

---

## Dependency graph (task level)

```
A1 (CIs) ──────────────┐
A2 (oracle) ───────────┤→ CHECKPOINT 1 → B1 → B2 → B3 → (B4) → CHECKPOINT 2
                                            → C1 → (C2) → CHECKPOINT 3 → D1
A1 ∥ A2 (independent)          B4 ∥ B3 (independent after B2)      C2 conditional on C1 gap
```

## Open decisions the implementing agent should surface (not silently pick)

1. Checkpoint 1 outcome if the oracle misses targets: recalibrate stickiness vs restate targets
   (owner call; both are defensible, must be documented world-first).
2. σ unit convention (state units vs per-metric total daily SD) — pick in B1, then it's frozen.
3. Whether B4 (naive-fooling confound) ships in this rework or is deferred (it is the sharpest
   demo of v1-vs-stub superiority but adds scope).
4. Exact CI-based restatements of the "zero Tier 2" targets (e.g. "upper 95% bound < 3%" for
   stable at n=100) — propose at Checkpoint 1.
5. Stable-cohort size increase (100 → 300–400) to tighten FP bounds — compute is trivial; decide
   at A1 whether report-profile cohort sizes change (note: changing cohort sizes changes the
   report data drawn from the seed namespace — decide BEFORE Phase D, never after seeing results).
