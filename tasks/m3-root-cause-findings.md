# M3 Root-Cause Findings & Recommendations

Status: exploration findings (deliverable for `tasks/m3-linguistic-group-investigation.md`)
Date: 2026-07-06
Method: CodeGraph-driven code exploration of `api/app/synthetic/`, `api/app/detection/`,
`api/app/synthetic/harness.py`, plus design-doc §5/§5a/§14a and `tasks/slice6-tuning-campaign.md`.
No report-profile runs were executed (anti-leakage discipline preserved).

## 0. TL;DR

The detector misses the targets primarily because of how the **synthetic world** is built, not
because the detector's thresholds (exhausted) or the tune→report split (mostly sampling noise)
failed:

1. **The world is a one-dimensional detection problem.** All 18 metrics load on a single shared
   AR(1) "sluggishness" scalar, and drift is injected into that same scalar. There is nothing for
   Mahalanobis / direction tables / multi-signal gates to exploit that a mean-of-z stub can't —
   which is exactly why v1 ties the stub.
2. **At spec-level drift magnitudes the problem is near-undetectable *for any detector*.** Drift
   enters the same channel as the sticky AR(0.88) noise; a back-of-envelope optimal-detector bound
   says 1–1.5σ drift cannot be reliably separated from ordinary latent excursions within 42 days.
   "Cliff not slope" is a property of the world, not (mainly) the detector.
3. The headline drift cohort runs at `magnitude_sigma: 5.0`, but design doc §14a specifies the
   drift cohort as **~1–1.5σ over 6–8 weeks**. The main cohort measured a scenario ~4× spec, and
   the spec-level scenario lives only in the MDD sweep, where detection is 2–6%.
4. The tune→report "generalisation gap" is **not statistically significant** at current cohort
   sizes (1/100 and 2/50 events vs 0; Fisher p ≈ 1.0 and ≈ 0.5). The real problem is that
   "zero Tier 2" targets are unfalsifiable at n=100/50.
5. **Adding a linguistic group helps ONLY if it gets its own partially-independent latent state.**
   Under the current single-latent world, linguistic metrics would ride the same scalar and add
   essentially zero information (quantified in §3.3). Recommendation: **yes, with caveats** — do it
   together with the multi-latent world restructure, which is the same piece of work.

Recommended sequence: (a) restructure the world's latent space (multi-latent + linguistic group +
spec-magnitude drift cohort), (b) add an oracle detectability bound to the harness, (c) then a
detector v2 (whitened/direction-corrected) behind the existing `Detector` protocol, (d) add CIs to
the eval metrics and restate the zero targets. Details in §5–§7.

## 1. Verified system facts (from code)

### 1.1 Generator (world.py, default.yaml)

Per-day, per-metric:

```
value = clamp( baseline[u,m] · weekday_mult
             + loading[u,m] · noise_sd[m] · day_state
             + N(0, noise_sd[m]) )                     # white, independent per metric

day_state = latent + drift_component + illness_component + outlier
latent    = 0.88 · latent_prev + N(0, 0.48)            # ONE scalar per user, shared by all 18 metrics
```

- Latent stationary SD = 0.48/√(1−0.88²) ≈ **1.011** (code does not normalize; `initial_sd 0.90`
  starts near steady state). Decorrelation time ≈ 8 days — excursions persist for a week-plus.
- The per-metric white noise is independent; **all cross-metric correlation and all drift comes
  through the one shared scalar**. Drift ramps (irregular monotone, 42–56 days, onset day 75–95) to
  `magnitude_sigma: 5.0` in state units, hitting all 18 metrics simultaneously, proportional to
  `loading · noise_sd`.
- Units subtlety: a metric's total daily SD ≈ `noise_sd · √(1 + loading²·1.02)` ≈ 1.42·noise_sd at
  loading 1.0. So "5.0σ" is ≈ **3.5σ of a metric's total daily SD**, and MDD-sweep "1.5σ" is
  ≈ **1.06σ total** — the sweep axis overstates the injected effect.
- Confounds: illness = +3.5 on the **same shared scalar** for 6–9 days (common-mode, recovers);
  holiday = presence-only (no value shift). Outliers: 2.5%/day, ±2.2 whole-day shocks.
- Group list is data-driven from YAML (no hardcoded group loop); the only metric-name hooks are
  `_INTEGER_METRICS`, `_UNIT_INTERVAL_METRICS`, `_LOW_USAGE_METRICS`, and the
  `usage.session_count` quality special-case in `world.py:31-37`.

### 1.2 Detector v1 (api/app/detection/)

- Frozen 21-day baseline; covariance with **0.90 diagonal shrinkage** (near-diagonal → Mahalanobis
  is close to a z-norm, another reason it can't beat the stub).
- **In-sample composite reference** (decision #10): Mahalanobis reference mean/SD computed on the
  same 21 rows that fit the baseline; the reference SD can collapse to `sd_floor`, inflating
  composite z — absorbed by the huge `h_composite: 250`.
- **Mahalanobis is not direction-corrected** (`scoring.py:89-92` uses raw `row − means`):
  improvements inflate the composite exactly like declines. Direction only affects per-feature
  CUSUMs (sign flip).
- One-sided CUSUM per feature (k=0.5, h=85) + composite CUSUM (k=0.5, h=250); no winsorization,
  no whitening. Tier 2 = composite alarm + ≥2 eligible groups each with ≥2 alarmed metrics
  (usage excluded via `counts_toward_multisignal: false` → Tier 2 requires keystroke AND mouse).
  Sustain days are 1/1; recovery reset after 7 days inside ±0.5 composite band.
- Detection engine core is config-driven; a new `linguistic:` group in `detection.yaml` is picked
  up automatically (baseline width, CUSUMs, gates, multisignal counting). Hardcoded group names
  exist only in tests and comments. DB/ingestion are generic (JSON feature groups; only
  `PROHIBITED_RAW_FIELDS` name screening applies).

### 1.3 Eval harness (api/app/synthetic/harness.py)

- tune vs report differ **only in master seed** (0 vs 10000); same config, cohort sizes
  (stable 100 / drift 50 / confound 25 holiday + 25 illness), 180 days.
- Main drift cohort at `magnitude_sigma 5.0`; MDD sweep = separate drift-only runs at
  (0.5, 0.75, 1.0, 1.25, 1.5, 2.0), n=50 each, 80%-within-56d threshold.
- **No confidence intervals or significance tests anywhere**; all point estimates.
- Detector selection: `Detector` protocol + hardcoded `{"drift","stub"}` factory branch — adding a
  v2 detector is a small, clean change (`harness.py:79-99`, `__main__.py:48-53`).
- Stub = mean |z| across 18 metrics vs diagonal 21-day baseline, 7-day rolling mean, run-length
  thresholds 1.5/2.5 sustained 3/5 days. No direction, no covariance, no groups, no recovery.

## 2. Root-cause ranking

### R1 (primary, structural): the world offers exactly one signal dimension — hypothesis 1 confirmed, but sharpened

Drift, illness, tired-week noise, and outliers all travel through the **same shared scalar**. The
18 metrics are 18 noisy views of one number. Consequences:

- Any detector that averages z-scores across metrics is already near-optimal at estimating the
  daily state. The matched-filter precision from 18 metrics is Σλ² ≈ 9.6 → daily state estimate
  SE ≈ **0.32 state-units**, small versus the latent's own SD of 1.01. The bottleneck is not
  measurement noise — it's that the latent itself wanders.
- Therefore Mahalanobis fusion, the direction table, and the K-of-N group gate have **no extra
  structure to exploit**: v1 ties the stub *by construction of the world*, and more simulated
  people or more threshold sweeps cannot change that (consistent with the exhausted-levers
  finding).
- The illness confound is a +3.5 common-mode bump — shaped exactly like early drift — so the only
  discriminator is duration/recovery, which both v1 and the stub effectively wait out.

### R2 (primary, coupled to R1): spec-level drift is below the world's detectability floor — hypothesis 2 confirmed with a twist

The "sticky noise" is not per-metric noise (that is white); it is the shared latent itself, and
drift is injected **into the same channel**. Back-of-envelope optimal bound: after whitening, the
innovation-mean shift from a ramp to magnitude D is ≈ slope + (1−φ)·level ≈ 0.12·D at plateau
(~0.25σ of the 0.48 innovation SD mid-ramp at D=1.5). Detecting a 0.2–0.4σ shift with near-zero
false alarms over 18k stable user-days takes many weeks *for the mathematically optimal detector*.
At D=5.0 the plateau shift is ~1.25σ/day — easy. **That is the "cliff not slope" — it is a
property of the world's signal geometry, not a tunable detector defect.**

Two calibration questions fall out (world-first, to be answered from literature/plausibility, not
from detector performance):

- Is it realistic that a transient "tired week" process has SD comparable to a clinically
  meaningful *permanent* decline (1σ latent excursion ≈ 1σ drift plateau) and ~8-day persistence?
  If real common-mode excursions are smaller or shorter, `ar_coefficient`/`innovation_sd` overstate
  difficulty and should be recalibrated with a source tag.
- Is it realistic that decline shifts **all 18 metrics simultaneously and proportionally**? The
  literature suggests domain-structured decline (motor vs linguistic vs usage don't move in
  lockstep). A single-latent world is simultaneously too hard (drift hides in the same channel as
  noise) and too easy (drift is a clean all-metric shift a naive stub catches).

### R3 (secondary, real): detector-form defects — hypothesis 3 partially confirmed

Real but bounded by R1/R2 — fixing these will not beat the world's information floor, but they
cost sensitivity and cleanliness:

1. In-sample composite reference (can collapse to `sd_floor` → inflated z, compensated by
   h_composite=250 — brittle scaling).
2. Mahalanobis not direction-corrected: benign improvement counts as anomaly, burning
   false-positive budget and forcing higher thresholds.
3. No winsorization: single outlier days (2.5% rate, ±2.2 shocks) punch large increments into
   un-clipped CUSUMs; h values are inflated to absorb this, slowing true detection.
4. CUSUM k=0.5 is tuned for ~1σ step shifts; for slow ramps in autocorrelated noise, smaller k /
   EWMA / GLR-style tests are better suited (consistent with the earlier finding that k=0.25
   doubles subtle-drift catch). Whitening (CUSUM on AR-innovations rather than raw z) is the
   principled fix for the sticky-noise false accumulation.
5. Shrinkage 0.90 makes the composite nearly diagonal — the covariance machinery is mostly
   switched off already.

### R4 (dissolved): tune→report gap is sampling noise — hypothesis 4 rejected as a root cause

The "failure to transfer" is 1/100 stable and 2/50 confound users vs 0/100 and 0/50 on tune.
Fisher exact: p = 1.0 and ≈ 0.50. Wilson 95% CIs: 1/100 → [0.2%, 5.4%]; 2/50 → [1.1%, 13.5%];
0/50 on tune → [0%, 7.1%]. These overlap completely. The timing shift (median 56→60d, 16%→10%
within 42d, i.e. 8/50→5/50) is similarly within noise. There is no evidence of overfitting; there
is evidence that **"zero Tier 2" targets are unfalsifiable at n=100/50** and should be restated as
CI upper bounds (e.g. "stable ever-Tier2 upper 95% bound < 3%") or evaluated at larger n
(generation cost is trivial per §14a).

### R5 (bookkeeping, but important): the headline cohort does not match the design spec

Design doc §14a: drift cohort = "sustained multi-signal ramp to **~1–1.5σ** over 6–8 weeks."
`default.yaml` runs the main cohort at **5.0** (state units, ≈3.5σ per-metric total SD). The
metrics everyone quotes (98% caught, median 60d) describe a scenario ~4× spec; the spec scenario
(MDD sweep 1.0–1.5) fails at 2–6%. Additionally, "σ" is ambiguous across the codebase (state
units vs per-metric-noise units vs total-daily-SD units — they differ by up to 1.42×); pick one
convention and label the MDD axis with it.

## 3. Why v1 ties the stub — and what would separate them

The stub (mean |z|, rolling 7-day mean) is close to the matched filter for a world where the only
signal is a shared scalar shift. v1's extra machinery is *designed* for structure the world does
not contain:

- Direction table → pays off when confounds/noise move metrics in the "wrong" direction; here
  everything moves along its loading sign.
- Mahalanobis → pays off when the correlation structure of drift differs from noise; here they are
  identical by construction (same scalar), and shrinkage 0.90 disables it anyway.
- Multi-group gate → pays off when false drivers are single-domain; here illness is common-mode
  across all groups.

**The lever that separates them is a harder, more realistic world** (multi-latent, domain-
structured drift, confounds that fool naive detectors — e.g. a single-domain excursion, or
direction-inconsistent noise), not further detector tuning. This matches the conclusion already
logged in project memory.

### 3.3 Quantified: a linguistic group riding the shared latent is worthless

Adding ~6 linguistic metrics with plausible loadings 0.35–0.55 to the *current* single-latent
world raises Σλ² from ≈9.6 to ≈10.9, improving the daily state-estimate SE from 0.322 to 0.302 —
a **6% reduction in measurement noise that was never the bottleneck** (the latent's own wandering
is). Detection curves would move by an imperceptible amount. Any observed improvement after such a
change should be treated as seed noise, not signal.

## 4. Linguistic group recommendation: YES, with structural caveats

**Verdict: yes — but only as part of a multi-latent world restructure, and it should be scoped as
one piece of work.** The Vizer & Sears gain (68.6% → 77.1%, AUC 0.80 combined) is evidence that
linguistic decline carries **partially independent** signal in reality. To be honest, the
generator must model that independence explicitly; the detector then genuinely earns its
multi-signal machinery.

### 4.1 World restructure (the enabling change)

Replace the single latent with a small factor model (all number-space; still no text, no
embedder — see §6):

```yaml
latent_states:
  global:      # common-mode "energy/tiredness" — what illness and tired weeks load on
    ar_coefficient: 0.88        # source_tag: assumed; revisit vs literature (R2)
    innovation_sd: 0.48
  motor:       # keystroke + mouse domain state
    ar_coefficient: 0.70        # shorter-lived domain wobble; source_tag: assumed
    innovation_sd: 0.35
  linguistic:  # writing-clarity domain state
    ar_coefficient: 0.70
    innovation_sd: 0.35
```

- Each metric's `day_state` becomes `w_global·global + w_domain·domain(group)`, with weights per
  group (keystroke/mouse → motor; linguistic → linguistic; usage → global only).
- **Drift loads on the domain latents (motor AND linguistic), not on global.** Illness stays on
  global. This makes drift *domain-structured and sustained* while confounds are *common-mode and
  transient* — the distinction the product claims to detect, and one a mean-of-z stub cannot
  exploit but the group-gate detector can.
- The motor↔linguistic drift correlation is the key honesty knob. Vizer's combined-model gain
  bounds it away from 1.0 (full redundancy would yield no gain); tag it
  `# source_tag: assumed, bounded by Vizer & Sears combined-gain` and pick something moderate
  (e.g. drift loads 1.0 on motor, 0.7–0.8 on linguistic, with per-user jitter).
- Keep drift cohort `magnitude_sigma` at the §14a spec (~1.5), and keep the 5.0 scenario as a
  separate "blatant" sanity cohort if wanted.

### 4.2 Proposed `linguistic:` generator block (literature-grounded starting point)

Units are natural; loadings deliberately **smaller than keystroke's** (linguistic-alone 60% <
keystroke-alone 68.6% in Vizer). All constants need final source tags before freezing.

```yaml
linguistic:
  idea_density_per_10_words:          # propositions per 10 words
    population_mean: 5.2              # source_tag: researched (Snowdon 1996 Nun Study range)
    between_user_sd: 0.55
    daily_noise_sd: 0.35
    state_loading: -0.45              # decline lowers idea density; source_tag: researched
    loading_user_sd: 0.10
  mattr:                              # moving-average type-token ratio, 0-1
    population_mean: 0.72             # source_tag: researched (typical adult MATTR-50)
    between_user_sd: 0.05
    daily_noise_sd: 0.03
    state_loading: -0.40              # lexical richness shrinks; source_tag: researched
    loading_user_sd: 0.10
  pronoun_noun_ratio:
    population_mean: 0.35             # source_tag: assumed (verify corpus norms)
    between_user_sd: 0.10
    daily_noise_sd: 0.06
    state_loading: 0.50               # word-finding -> pronoun substitution; source_tag: researched
    loading_user_sd: 0.10
  mean_sentence_length_words:
    population_mean: 14.0             # source_tag: assumed (register-dependent)
    between_user_sd: 3.5
    daily_noise_sd: 2.0
    state_loading: -0.35              # syntactic simplification; source_tag: researched
    loading_user_sd: 0.10
  self_correction_rate_per_100_words:
    population_mean: 2.0              # source_tag: assumed
    between_user_sd: 0.8
    daily_noise_sd: 0.6
    state_loading: 0.55               # fillers/self-corrections rise; source_tag: design-doc §5
    loading_user_sd: 0.12
  semantic_coherence_global:          # 0-1 cosine; a NUMBER here — no embedder in the generator
    population_mean: 0.82             # source_tag: assumed (embedder-dependent scale)
    between_user_sd: 0.05
    daily_noise_sd: 0.03
    state_loading: -0.50              # coherence erodes; source_tag: researched (§5a)
    loading_user_sd: 0.10
```

Generator touchpoints: add `mattr` and `semantic_coherence_global` to `_UNIT_INTERVAL_METRICS`;
none are integer or low-usage metrics; metric names contain no `PROHIBITED_RAW_FIELDS` tokens.

### 4.3 Matching detection rows (`api/config/detection.yaml`)

```yaml
# linguistic (6) — writing clarity
- { group: linguistic, metric: idea_density_per_10_words,          direction: lower_worse,  source_tag: researched }
- { group: linguistic, metric: mattr,                              direction: lower_worse,  source_tag: researched }
- { group: linguistic, metric: pronoun_noun_ratio,                 direction: higher_worse, source_tag: researched }
- { group: linguistic, metric: mean_sentence_length_words,         direction: lower_worse,  source_tag: researched }
- { group: linguistic, metric: self_correction_rate_per_100_words, direction: higher_worse, source_tag: design-doc }
- { group: linguistic, metric: semantic_coherence_global,          direction: lower_worse,  source_tag: researched }

feature_groups:
  linguistic:
    counts_toward_multisignal: true   # eligible to confirm Tier 2, unlike usage
```

The detection core picks this up automatically (verified: grouping, CUSUMs, Mahalanobis width,
gates are all config-driven). Update the test fixtures that hardcode
`{"keystroke","mouse","usage"}` and re-run the full tuning campaign on the tune profile only.
With 3 eligible groups, revisit `tier2_min_groups` (2-of-3 becomes meaningful; 3-of-3 was
previously a 0%-detection cliff).

### 4.4 Anti-leakage statement

- All linguistic constants above come from §5/§5a literature and corpus norms, chosen **before**
  any detector run; none may be adjusted based on report metrics. Remaining `assumed` tags must be
  resolved from sources or explicitly defended, exactly like existing metrics.
- The world restructure (factor model, drift-on-domain-latents) is justified by realism arguments
  (domain-structured decline in the literature; illness as common-mode), not by what the detector
  needs. It happens to help the detector *because the product hypothesis is that reality has this
  structure* — that is the legitimate version of the argument, and it should be written up this
  way for judges.
- Tune/report seed namespaces stay untouched; all sweeps stay on `--profile tune`.

## 5. Complementary levers (cheaper / orthogonal)

1. **Oracle detectability bound (do this first — it's an afternoon).** Add a `--detector oracle`
   that consumes the true latent/drift state (or the matched-filter estimate) and reports
   best-possible detection curves per magnitude. If the oracle cannot hit 80%-within-56d at spec
   magnitude, the targets are infeasible in that world *by any detector* — that is a finding to
   take to the design doc (adjust targets or world), and it inoculates against endless detector
   rework. The `Detector` protocol makes this trivial; the world would need to expose per-day
   ground truth to the harness (eval-only plumbing).
2. **Eval statistics:** add Wilson CIs to `metrics.py`; restate "zero Tier 2" targets as CI upper
   bounds; optionally raise stable cohort to 300–400 users (compute is trivial).
3. **Detector v2** (new `Detector` impl; after the world restructure so gains are measurable):
   direction-corrected one-sided composite (only "worse" deviations accumulate), out-of-sample or
   leave-one-out composite reference (fixes decision #10 bias), winsorize z at ±4, and whiten —
   CUSUM on AR(1) innovations fitted per-user during baseline rather than on raw z. Expect h
   values to drop by an order of magnitude and outlier robustness to improve.
4. **Units cleanup:** define one σ convention (recommend: per-metric *total* daily SD) and relabel
   `magnitude_sigma` and the MDD axis accordingly.

## 6. Two-worlds confirmation (§4b of the brief)

Confirmed in code: the generator and the entire M3 evaluation operate purely in number-space
(`world.py` samples every metric from distributions; nothing tokenizes, embeds, or touches text).
`semantic_coherence_global` in the generator is just another sampled number. The embedding model
exists only in the future M6 desktop-capture path and has **zero effect on M3 metrics**. No one
should wire spaCy/NLTK/an embedder into the eval.

## 7. Suggested sequencing

1. Oracle bound + eval CIs (small, de-risks everything else, no leakage exposure).
2. World restructure: multi-latent factor model + linguistic group + spec-magnitude drift cohort
   + confound variants that can fool a naive detector (single-domain excursion). Freeze constants
   with source tags first.
3. Re-run tuning campaign on tune profile; detector v2 if the oracle says headroom exists and v1
   structure still underperforms it materially.
4. One report run at the end, with CIs, reported as-is.
