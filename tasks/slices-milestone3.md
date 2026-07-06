# Slices — Milestone 3: Detection Engine

Status: Draft for review
Date: 2026-07-06
Source plan: `tasks/plan-milestone3.md`
Note: Vertical tracer-bullet slices. Not published as GitHub issues (per instruction).

## Overview

| # | Title | Type | Blocked by |
|---|-------|------|------------|
| 1 | Tracer bullet: type move + config plumbing + minimal detector in harness | AFK | None |
| 2 | Baseline + scoring: shrunk covariance, direction table, Mahalanobis | AFK | 1 |
| 3 | CUSUM layer: one-sided accumulators, per-feature + composite | AFK | 2 |
| 4 | Tiers, recovery-reset, episodes, enriched DetectionResult | AFK | 3 |
| 5 | `--set` overrides + stub-vs-real harness comparison | AFK | 1 |
| 6 | Tuning campaign: sweeps, frozen config, one report run, metrics slide | HITL | 4, 5 |
| 7 | Docs: detection-engine spec + TESTING.md + path maps | AFK | 6 |

Slice 1 punches the thinnest possible path through the M3 architecture
(`detection.yaml` → `DriftDetector` behind the existing protocol → harness →
labeled report) so every later slice deepens a working loop instead of building
toward a first light. Slice 5 is independent of the detection math and can run
in parallel with slices 2–4. Slice 6 is HITL — the owner tunes the detector
personally (plan decision #11); tests never assert effectiveness.

---

## Slice 1 — Tracer bullet: type move + config plumbing + minimal detector in harness

**Type:** AFK · **Blocked by:** None

### What to build

The complete M3 loop, every part deliberately thin. Create `api/app/detection/`
with `types.py` and `config.py`; **move** `Tier`, `TierState`, and the
`Detector` protocol from `app/synthetic/detector.py` into
`app/detection/types.py` and update all synthetic imports (the anti-leakage
test — `app.synthetic.world` imports nothing from `app.detection` — must remain
true and keep guarding the import that matters). Add
`api/config/detection.yaml` + pydantic models covering every knob from plan
§2/§4 (thresholds, shrinkage, direction table shape, tier gates, recovery,
sustain days), commented in the M2 source-tagged style — placeholder values are
fine; slices 2–4 give them meaning and slice 6 tunes them.

Add a **minimal** `DriftDetector` in `app/detection/detector.py`
(`name = "drift-detector-v1"`): frozen mean/SD baseline on
`baseline_usable_days`, diagonal-only composite z, placeholder tier mapping —
functionally stub-level, but living in the real package, configured from
`detection.yaml`, behind the real protocol. Harness gains detector selection
(`--detector drift|stub`, default `drift`); reports record detector name and a
detection-config hash alongside the existing world-config hash.

### Acceptance criteria

- [x] `Tier`/`TierState`/`Detector` live in `app/detection/types.py`; synthetic imports updated; full existing M2 suite green after the move.
- [x] Anti-leakage test still passes and still asserts the world/injection modules import nothing from `app.detection`.
- [x] `api/config/detection.yaml` loads through a pydantic model; an invalid config fails with a clear error; no test reads the real file (fixture configs only, plan decision #11).
- [x] `evaluate --detector drift` runs all three cohorts end-to-end with the minimal detector; `--detector stub` still works unchanged.
- [x] Report JSON records detector name + detection-config hash; output labeled `drift-detector-v1`.
- [x] ruff / mypy / pytest all pass with the new package included.

### Blocked by

None — can start immediately.

---

## Slice 2 — Baseline + scoring: shrunk covariance, direction table, Mahalanobis

**Type:** AFK · **Blocked by:** Slice 1

### What to build

The statistical core, replacing the minimal detector's internals while keeping
its interface. `baseline.py`: collect the first `baseline_usable_days` usable
days; freeze per-metric means/SDs (SD floor) and the **shrunk covariance**
`Σ_used = (1−α)·Σ_observed + α·diag(Σ)` with its inverse; enforce an α lower
bound (~0.1) and a condition-number guard; refuse to score pre-freeze; compute
the **in-sample composite reference** (mean/SD of the baseline days' own
Mahalanobis distances — plan decision #10). `scoring.py`: per-feature z-scores,
direction correction from the **18-row direction table** (sign-flipped so
positive = worse; `direction: both` marks ambiguous metrics), Mahalanobis D,
and the composite z against the in-sample reference. The direction table lands
in `detection.yaml` with per-row source tags (`researched` / `design-doc` /
`assumed`) — it is spec content as much as config; the owner reviews the tags
at PR time.

### Acceptance criteria

- [x] Shrinkage formula verified on a hand-computed 2–3 metric fixture; α=1 reproduces the diagonal-only case exactly.
- [x] Mahalanobis verified on a hand-computable 2×2 correlated case; SD floor and α lower bound covered by tests.
- [x] Direction table has all 18 metrics, each with a direction and source tag; table-driven test asserts the correction flips exactly the configured signs.
- [x] In-sample composite reference computed at freeze; a stable post-baseline day scores near composite z ≈ 0 on a hand-built fixture.
- [x] Detector refuses to score before the baseline freezes; a user who never reaches `baseline_usable_days` usable days stays Tier 0 forever.
- [x] Thin days (`usable_day: false`) never enter the baseline (regression test at the new layer).

### Blocked by

- Slice 1 (package, config, and protocol seam).

---

## Slice 3 — CUSUM layer: one-sided accumulators, per-feature + composite

**Type:** AFK · **Blocked by:** Slice 2

### What to build

`cusum.py`: a one-sided CUSUM accumulator — `S = max(0, S + z − k)`, alarm at
`h`, explicit `reset()` — plus a two-sided variant for `direction: both`
metrics. Wire into `DriftDetector`: 18 per-feature CUSUMs on
direction-corrected z-scores and one composite CUSUM on the composite z, the
**same class with zero special-casing**. Interim tier mapping until slice 4:
composite CUSUM alarm → Tier 1; Tier 2 unreachable. Thin days feed no
accumulator.

### Acceptance criteria

- [x] Crafted-sequence tests: steady small drift (z ≈ 1) accumulates and crosses h; pure noise around zero drains and never alarms; a step-dip builds then drains at rate k after the input returns to baseline; `reset()` zeroes state.
- [x] Allowance k defaults to 0.5 and is config-injected in tests, never read from `detection.yaml`.
- [x] Two-sided variant alarms on persistent change in either direction; one-sided never alarms on improvement (negative corrected z).
- [x] Composite CUSUM reuses the identical accumulator class (asserted structurally, not by copy-paste review).
- [x] Harness still runs end-to-end with the interim Tier 1 mapping.

### Blocked by

- Slice 2 (direction-corrected z-scores and composite z to accumulate).

---

## Slice 4 — Tiers, recovery-reset, episodes, enriched DetectionResult

**Type:** AFK · **Blocked by:** Slice 3

### What to build

`tiers.py`, completing the detector. Group aggregation: a group drifts when
≥ `group_alarm_min_metrics` (2) of its metrics are in CUSUM alarm; per-group
`counts_toward_multisignal` flag with **`usage: false`** (plan decision #4).
Tier rule: Tier 1 = composite CUSUM in alarm sustained `tier1_sustain_days`;
Tier 2 = composite alarm + ≥ `tier2_min_groups` (2) eligible groups drifting,
sustained `tier2_sustain_days`. **Sticky transitions:** only 0→1→2 and any→0
are legal; the sole demotion path is **recovery-reset** — composite z within
`recovery_band` (±0.5) for `recovery_days` (7) consecutive usable days resets
every CUSUM to zero, demotes to Tier 0, and closes the episode. **Episode
bookkeeping:** open on leaving Tier 0 (user, start date), track max tier
reached, close on recovery — the identity M5 dedups on. Replace `TierState`
output with the enriched **`DetectionResult`** (tier, composite score,
per-group drift status, per-feature CUSUM levels, open episode) — harness reads
`.tier` unchanged.

### Acceptance criteria

- [ ] Property-style test: random score sequences never produce an illegal transition (no 1→0 or 2→1 without recovery-reset, no 0→2 skip).
- [ ] Recovery-reset erases accumulated evidence: a scripted dip-recover-then-drift sequence detects the drift no earlier than a never-dipped control (head-start test).
- [ ] With `usage` ineligible, keystroke+usage drift alone never reaches Tier 2; keystroke+mouse does (fixture configs with low test thresholds).
- [ ] Episodes open/close correctly with max-tier recorded; a second episode after recovery gets a new identity.
- [ ] Unknown metric groups are ignored (forward-compat with M6 linguistic); a known-but-missing metric fails loudly.
- [ ] Thin days advance neither sustain counters nor the recovery counter.
- [ ] All tests use injected fixture configs; retuning `detection.yaml` can never break this suite.

### Blocked by

- Slice 3 (alarm states to aggregate and reset).

---

## Slice 5 — `--set` overrides + stub-vs-real harness comparison

**Type:** AFK · **Blocked by:** Slice 1

### What to build

The sweep mechanism (plan decision #8) — deliberately small, no dedicated
tuner. `evaluate` gains repeatable `--set dotted.path=value` overrides reaching
both the world config and the detection config; invalid keys fail immediately
with the valid-key list; every applied override is recorded in the JSON report
so the tuning history is self-documenting. A sweep is then a shell loop.
Confirm the stub comparison path: same cohort, `--detector stub` vs
`--detector drift`, two labeled reports — the raw material for the metrics
slide's motivation pair.

### Acceptance criteria

- [ ] `--set detection.cusum.h_composite=5.0 --set world.cohorts.stable.size=10` style overrides apply to a run without touching any YAML file.
- [ ] Unknown or mistyped keys fail fast, listing valid keys; type errors surface through pydantic validation.
- [ ] Applied overrides + resulting config hashes recorded in the report JSON.
- [ ] Seeds remain non-settable via `--set` (the M2 profile rule holds; test).
- [ ] Back-to-back stub and drift runs on the same profile produce two reports distinguishable by detector name.

### Blocked by

- Slice 1 (config plumbing + detector selection; parallel with slices 2–4).

---

## Slice 6 — Tuning campaign: sweeps, frozen config, one report run, metrics slide

**Type:** HITL · **Blocked by:** Slice 4, Slice 5

### What to build

Owner-driven tuning per plan §4 — this slice produces **numbers and a frozen
config, not code** (small sweep scripts allowed). Sweep the four tuned knobs
(`h_feature`, `h_composite`, tier sustain days, `covariance_shrinkage`) on
`--profile tune`; run the one-off `baseline_usable_days` ∈ {21, 28, 42}
sensitivity sweep and record the outcome either way. Pick a **plateau** config
(neighbors perform similarly), freeze it into `detection.yaml` with a comment
naming the sweep it came from, then run `--profile report` **exactly once**.
Produce the metrics slide artifact from that single report: FP rate,
time-to-detection, MDD curve — `drift-detector-v1` alongside `stub-zscore-v0`.
HITL because every judgment here is the owner's: which knobs to push, plateau
vs peak, and whether targets vs findings trade correctly.

### Acceptance criteria

- [ ] Sweep runs recorded via the `--set` report trail (tune profile only); chosen config sits on a plateau, noted in the freeze comment.
- [ ] `baseline_usable_days` sweep outcome recorded for the spec, whatever the result.
- [ ] `detection.yaml` frozen with the tuned values and provenance comment.
- [ ] `--profile report` run once against the frozen config; its JSON is the single source for all headline numbers.
- [ ] Metrics slide artifact produced: FP / TTD / MDD, real vs stub, labeled with detector name + config hash.
- [ ] Design-doc targets checked against the report: Tier 2 on drift within 4–6 weeks; zero Tier 2 on stable and confound cohorts — met, or the gap documented as a finding (plan §7), never patched by re-running report.

### Blocked by

- Slice 4 (the complete detector).
- Slice 5 (the sweep mechanism).

---

## Slice 7 — Docs: detection-engine spec + TESTING.md + path maps

**Type:** AFK · **Blocked by:** Slice 6

### What to build

`docs/specs/2026-07-06-detection-engine.md`: the algorithm end-to-end in plain
language (baseline freeze → shrinkage → direction-corrected z → per-feature
CUSUM → Mahalanobis + empirical composite reference → group aggregation → tier
rules → recovery-reset → episodes); the 18-row direction table with source
tags; structural-conventions-vs-tuned-knobs split (plan §4); the tuning
discipline including the **report-runs-once rule**; the tuned values and sweep
provenance from slice 6; honest caveats (in-sample composite bias, shrinkage
rationale, non-recovering dip ≡ decline by design, baseline-days sweep
outcome). `docs/TESTING.md`: a detection section stating the
mechanics-vs-effectiveness split (tests use injected configs; effectiveness
lives only in labeled harness reports). Path maps: `app/detection/` +
`api/config/detection.yaml` into `api/CLAUDE.md` and `docs/README.md`;
`docs/CONFIGURATION.md` gains the note that detection thresholds are
file-based config, not env vars.

### Acceptance criteria

- [ ] Spec covers algorithm, direction table + sources, conventions-vs-knobs, tuning discipline, tuned values + provenance, and all listed caveats.
- [ ] `docs/TESTING.md` states the mechanics-vs-effectiveness testing split and links to the spec.
- [ ] `api/CLAUDE.md` and `docs/README.md` list the new package, config file, and detector-selection / `--set` usage.
- [ ] `docs/CONFIGURATION.md` notes the file-based detection config.
- [ ] A newcomer can rerun the tuning loop (sweep → freeze → single report) from the docs alone.

### Blocked by

- Slice 6 (documents the finished, tuned state — not intentions).

---

## Deferred (not in these slices — see plan §8)

Detection-on-ingest and baseline/tier persistence to Postgres (M4), notification
dedup/cooldown and email suppression (M5 — episodes are M3's contribution),
linguistic feature group (M6 stretch; slots in via direction table + group
flag), guarded slow baseline adaptation (roadmap), one-class models (§9b
optional flavour), retrospective change-point segmentation (recovery-reset
covers it), and CI assertions on detection effectiveness (plan decision #11).
