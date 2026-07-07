# M3 Detection Problem + Linguistic-Group Investigation — Handoff Brief

Status: exploration brief for a follow-on agent
Date: 2026-07-06
Author: prepared with Claude for justinwong2

## 0. Purpose

Two linked jobs for the exploring agent:

1. **Understand and characterise the current M3 detection-quality problem** (the detector
   misses the design-doc targets and, at n=200, does not significantly beat a naive
   z-score stub).
2. **Scope adding a 4th feature group — `linguistic` — to the SYNTHETIC WORLD and the
   detector**, as a candidate lever to improve discrimination. Decide whether it helps and
   how to add it *honestly* (without violating the anti-leakage rule).

This is an **exploration + design** task, not an implement-now task. Produce findings and a
recommended plan.

## 1. System context (read first)

- Project: Cognitive Fingerprint — passive, per-person cognitive-drift detector. Non-diagnostic.
- Detection is **unsupervised per-person drift detection**: personal frozen baseline (mean/SD/
  covariance over 21 usable days) → per-feature z-scores → Mahalanobis composite + per-feature
  CUSUM → tier state machine (Tier 0/1/2). No labels, no supervised model.
- **There is no clinical ground truth.** The synthetic evaluation harness *is* the middle layer
  of the validation story: literature validates the signals; synthetic eval validates the
  detector; clinical validation is future work.
- Key design sections to read: `cognitive-fingerprint-design-doc.md` §5, §6, §7, §9, §14a, §16;
  `docs/specs/2026-07-06-detection-engine.md`; `docs/specs/2026-07-05-synthetic-data.md`.

### Relevant code paths

```
api/app/synthetic/config/default.yaml   Generator config: feature_groups keystroke/mouse/usage (18 metrics). NO linguistic.
api/app/synthetic/world.py              World-first generator: latent state, presence, drift ramp, confounds.
api/app/synthetic/config.py             Pydantic config models for the generator.
api/config/detection.yaml               Detection thresholds + 18-row direction table (keystroke 7 + mouse 7 + usage 4). NO linguistic.
api/app/detection/                      baseline.py, scoring.py (Mahalanobis), cusum.py, tiers.py, detector.py
api/evaluation/detection_eval.py        Evaluation harness (three cohorts, metrics).
tasks/slice6-tuning-campaign.md         The tuning campaign + frozen config + the failing report-profile run.
```

Run the eval:
```
cd api
uv run python -m app.synthetic evaluate --profile tune     # sweep thresholds (tune seeds)
uv run python -m app.synthetic evaluate --profile report    # metrics on disjoint report seeds
uv run python -m app.synthetic evaluate --profile report --detector stub   # naive baseline
```

## 2. The current problem (what is failing)

After a disciplined grid-search tuning campaign (see `tasks/slice6-tuning-campaign.md`), the
tuned detector hit a clean plateau on the **tune** seeds (zero Tier-2 false positives, ~56-day
median detection) but **missed every design-doc target on the disjoint `report` seeds**:

| Design target (§14a / §16 M3) | Report-cohort result |
|---|---|
| Stable cohort: **zero** Tier 2 | 1.0% of users fired Tier 2 |
| Confound cohort: **zero** Tier 2 | 4.0% of users fired Tier 2 |
| Drift cohort: Tier 2 within **4–6 weeks** (28–42 days) | **median 60 days**; only 10% within 42 days |
| MDD curve reaches 80% within 56 days | **No** drift magnitude reached 80%; MDD = n/a |

Additional finding (from project memory, `project-m3-evaluation-findings.md`):
- **"Cliff not slope":** the detector reliably catches large obvious shifts (~5σ) but misses
  subtle realistic 1–2σ drift.
- **At n=200, the v1 detector does NOT significantly beat the naive z-score stub.** The
  Mahalanobis+CUSUM machinery is not extracting more signal than a per-feature z-score baseline.
- Tuning knobs and "more simulated people" levers are **exhausted**. The conclusion logged by
  the original author: this is a **detector-structure or synthetic-world calibration** question,
  NOT an invitation to re-tune against the report profile until it looks good.

## 3. Root-cause hypotheses to investigate

The exploring agent should weigh these, not assume any one:

1. **Too few independent signal dimensions.** Only 3 feature groups exist (keystroke, mouse,
   usage), and usage is low-weight/confound-prone and cannot confirm Tier 2. Mahalanobis fusion
   and the "K-of-N features agree" gate both get stronger with more *independent* drifting
   dimensions. → motivates the linguistic group (§4 below).
2. **Signal buried in sticky noise.** `default.yaml` uses `ar_coefficient: 0.88` (highly
   autocorrelated day-to-day noise) with the drift as a slow 42–56 day ramp. Early in the ramp,
   true daily drift is tiny next to an AR(0.88) excursion that can wander for weeks and mimic a
   trend. Note the paradox: `drift.magnitude_sigma` is **5.0** (huge endpoint) yet detection is
   still slow and MDD never hits 80% — suggesting the bottleneck is ramp-vs-noise dynamics, not
   signal magnitude. Investigate whether AR(0.88) is realistic / whether it is the true blocker.
3. **Detector structure.** CUSUM on a slow ramp in autocorrelated noise may be mistuned in form,
   not just thresholds. Consider EWMA, a change-point method, or reweighting the composite vs
   per-feature gate. The design doc lists one-class models (isolation forest) as an optional (b).
4. **Tune→report generalisation gap.** The plateau did not transfer to fresh seeds. Understand
   whether this is overfitting the tune seeds or genuine variance; it constrains how much any
   single lever can be trusted.

## 4. The linguistic-group hypothesis (the main lever to scope)

### 4a. Research backing (corrected — verified 2026-07-06)

The design doc §5 previously claimed "keystroke-timing alone ≈77%" and "later work found
keystroke+linguistic didn't beat keystroke alone." **Both are wrong.** Verified against the
original Vizer & Sears study (NC vs PreMCI, ~79 participants) as reported in a 2020 review:

| Feature set | Accuracy |
|---|---|
| Keystroke timing alone | 68.6% |
| Linguistic alone | 60% |
| **Keystroke + linguistic combined** | **77.1%**, sens/spec 0.83–0.7, **AUC 0.80** |

Combining substantially improved detection (68.6% → 77.1%). The broader literature agrees
multimodal keystroke+NLP beats either alone. So **linguistic is expected to add real,
partially-independent signal** — supporting the hypothesis that a linguistic group could move
the whole ROC curve outward (faster detection + fewer false positives), not just slide the
operating point.

Sources:
- Frontiers Digital Health 2020 review: https://www.frontiersin.org/journals/digital-health/articles/10.3389/fdgth.2020.567158/full
- Vizer & Sears original (Springer): https://link.springer.com/chapter/10.1007/978-3-642-25364-5_34
- Keystroke-dynamics meta-analysis (Nature Sci Rep 2022): https://www.nature.com/articles/s41598-022-11865-7

ACTION: also fix design-doc §5 row 1 to reflect these numbers.

### 4b. CRITICAL: two separate "linguistic" worlds — do not conflate

There are two completely separate places "linguistic" lives. Only ONE affects M3 metrics.

- **Desktop capture (M6 stretch, REAL):** classic NLP (spaCy/NLTK) + a small on-device embedder
  run on the user's *actual typed text* to compute linguistic *numbers* (propositional density,
  type-token ratio, POS ratios, semantic coherence). Text is processed on-device and discarded;
  only numbers leave. **The embedding model exists ONLY here, and only for semantic coherence.**
  This path has **ZERO effect on M3 evaluation metrics** — the eval never touches live text.

- **Synthetic generator (M2/M3, what moves the metrics):** operates **entirely in number-space**.
  It never generates text and never runs an embedding model. It samples each feature value from a
  statistical distribution, exactly like the existing keystroke/mouse/usage metrics.

**Therefore: to improve M3 metrics you add a linguistic group to the GENERATOR + detector direction
table (number-space). You do NOT need any text, any embedder, or the desktop capture path.** The
common misconception ("run an embedding model on their text to detect drift") applies only to the
real desktop capture, which is a separate, later, demo-facing concern.

### 4c. How to add a linguistic group to the generator (concrete)

Each metric in `default.yaml` under `feature_groups:` is a number sampled from a distribution
with a latent-state drift loading. Example (existing keystroke metric):

```yaml
feature_groups:
  keystroke:
    flight_time_median_ms:
      population_mean: 145.0
      between_user_sd: 35.0      # per-user heterogeneity
      daily_noise_sd: 18.0       # day-to-day noise
      state_loading: 1.00        # how strongly the hidden sluggishness state drags this during drift
      loading_user_sd: 0.12
      weekday_multiplier: 1.00
      weekend_multiplier: 1.00
```

To add linguistic, add a sibling `linguistic:` block with metrics grounded in §5/§10 of the
design doc, e.g. propositional/idea density, type-token ratio (or MATTR), pronoun:noun POS ratio,
mean sentence length, filler/self-correction rate, and (optionally) semantic coherence. For each:
- set `population_mean`, `between_user_sd`, `daily_noise_sd` in that metric's natural units;
- set `state_loading` to a **literature-justified** magnitude and **direction** (decline lowers
  idea density / TTR / coherence, raises pronoun rate and fillers);
- decide the correlation structure: linguistic must add *some* independent variance, not merely
  co-move with keystroke, or Mahalanobis gains little. Check how `world.py` induces cross-feature
  correlation (shared latent state vs. per-metric noise) and whether a partially-independent
  linguistic latent is needed.

Then add matching rows to the **detection direction table** in `api/config/detection.yaml`
(currently 18 rows: keystroke 7 + mouse 7 + usage 4) so the detector actually consumes the group,
and confirm the group is eligible to *confirm* Tier 2 (usage is deliberately not).

### 4d. Anti-leakage constraint (do NOT violate)

Per design doc §14a: **never tune-and-report on the same data, and write the generator
"world-first," not "detector-first."** The linguistic effect sizes (`state_loading`, means,
variances) must come from **literature / research notes**, NOT be reverse-engineered to make the
detector pass. If you set linguistic drift to whatever makes the metric go up, the improvement is
circular and indefensible to judges. Justify every constant with a source tag, like the existing
metrics do (`# source_tag: researched.`). Keep the tune/report seed split intact.

## 5. Deliverables expected from the exploration

1. A written characterisation of *why* the detector misses targets (rank the §3 hypotheses with
   evidence from the code and eval runs).
2. A yes/no/with-caveats recommendation on whether adding a linguistic group is likely to move the
   report-cohort metrics, and by roughly how much / under what independence assumptions.
3. If yes: a concrete, literature-grounded `linguistic:` config block proposal + the matching
   detection direction rows, with source justifications and an explicit statement of how
   anti-leakage is preserved.
4. A note on whether the AR-noise / ramp calibration (hypothesis 2) is a competing or complementary
   lever, since it may be cheaper and closer to the real root cause.
5. Confirmation of the two-worlds distinction in §4b so no one wastes time wiring an embedding model
   into the eval.

## 6. Explicit non-goals

- Do NOT re-run the report profile repeatedly to chase a passing number (leakage).
- Do NOT build the desktop on-device linguistic capture here (that is M6 stretch, separate work,
  and does not affect these metrics).
- Do NOT introduce population-norm / cross-person scoring; personal baselines only.
