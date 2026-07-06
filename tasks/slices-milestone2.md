# Slices — Milestone 2: Synthetic World (Generator + Evaluation Harness)

Status: Draft for review
Date: 2026-07-05
Source plan: `tasks/plan-milestone2.md`
Note: Vertical tracer-bullet slices. Not published as GitHub issues (per instruction).

## Overview

| # | Title | Type | Blocked by |
|---|-------|------|------------|
| 1 | Tracer bullet: minimal world → stub detector → metrics printout | AFK | None |
| 2 | World realism: latent state, presence model, structure | AFK | 1 |
| 3 | Drift + confound injection with known onset | AFK | 2 |
| 4 | Full metrics, MDD sweep, tune/report seed profiles | AFK | 3 |
| 5 | Calibration research → `default.yaml` constants | HITL | 2 |
| 6 | `seed-demo`: synthetic history through real ingestion | HITL | 3, 5 |
| 7 | Docs: synthetic-data spec + TESTING.md + path maps | AFK | 4, 5, 6 |

Slice 1 punches the thinnest possible path through the entire M2 architecture
(config → generator → streaming detector → metrics → report) so every later
slice deepens a working loop instead of building toward a first light. Slice 5
is HITL (research choices need the owner's judgment) and runs in parallel with
slices 3–4 once slice 2 lands.

---

## Slice 1 — Tracer bullet: minimal world → stub detector → metrics printout

**Type:** AFK · **Blocked by:** None

### What to build

The complete M2 loop, every part deliberately thin. New package
`api/app/synthetic/` with: a pydantic-validated loader for
`app/synthetic/config/default.yaml` (add `pyyaml` + `numpy` deps); a **crude**
generator — per-user baseline means sampled from placeholder constants, simple
daily noise, every day present and usable (realism comes in slice 2); the
streaming `Detector` protocol (`start_user()`, `observe_day(day) -> TierState`,
no look-ahead possible by construction); the naive z-score stub (freeze
mean/SD on first 21 usable days; composite |z| rolling over 7 usable days;
Tier 1 > 1.5 sustained 3 usable days, Tier 2 > 2.5 sustained 5 — placeholder
values, explicitly untuned); and a harness that generates a small stable +
drift-stub cohort, streams days in order, and prints an FP/TTD table plus a
JSON report to `api/reports/` (gitignored), labeled `stub-zscore-v0`.

Generated days are represented so they serialize through the **real**
`DailyFeatureVectorRequest` model — schema compatibility is a property from
day one, not a retrofit.

Entry point: `uv run python -m app.synthetic evaluate` runs end-to-end.

### Acceptance criteria

- [ ] `python -m app.synthetic evaluate` generates cohorts in memory, runs the stub, prints a metrics table, and writes a JSON report — no DB, no Docker.
- [ ] `default.yaml` loads through a pydantic model; an invalid config fails with a clear error.
- [ ] `Detector` protocol receives days strictly one at a time in date order; the harness never exposes future days.
- [ ] Stub freezes its baseline on the first 21 usable days and emits tier states per the placeholder rule.
- [ ] Every generated day validates through the real `DailyFeatureVectorRequest` (imported, not duplicated) — asserted by test.
- [ ] Report JSON records detector name, config snapshot/hash, cohort sizes, and metric values.
- [ ] `api/reports/` gitignored; `pyyaml`/`numpy` added via `uv`; ruff/mypy/pytest all pass with the new package included.

### Blocked by

None — can start immediately.

---

## Slice 2 — World realism: latent state, presence model, structure

**Type:** AFK · **Blocked by:** Slice 1

### What to build

Replace the crude generator internals with the world-first model (plan §2
decisions 4–5), keeping the slice-1 interfaces intact. Per-user priors:
baseline mean and variance per metric sampled from population constants;
per-user loadings. Hidden AR(1) "sluggishness" state per user; each feature =
personal baseline × weekday/weekend multiplier + loading × state +
feature-specific noise — correlated features and tired weeks emerge from the
shared cause, not from a hand-set correlation matrix. Occasional outlier days.
Presence model: per-user usage rhythm (weekend skippers vs daily users),
random one-off absences (absent day = **no vector emitted**), thin days
(`usable_day: false`). Generation is deterministic per
(master seed, user index).

Constants in `default.yaml` may still be placeholder-plausible — slice 5
refines the numbers without touching this code.

### Acceptance criteria

- [x] Same master seed ⇒ byte-identical cohort; different seeds ⇒ different users (determinism test).
- [x] Features driven by the shared hidden state actually correlate across days within a user (sanity test with loose bounds).
- [x] Consecutive days are autocorrelated (tired weeks exist); shuffled-day comparison shows the AR structure (loose statistical test, fixed seed).
- [x] Weekend/weekday usage differs for users with weekday rhythms; absent days produce no vector; thin days carry `usable_day: false`.
- [x] Stub's 21-usable-day baseline correctly skips absent and thin days (test).
- [x] All generated days still validate through `DailyFeatureVectorRequest`; harness output from slice 1 still runs unchanged.

### Blocked by

- Slice 1 (interfaces + tracer loop).

---

## Slice 3 — Drift + confound injection with known onset

**Type:** AFK · **Blocked by:** Slice 2

### What to build

The two pattern classes the detector must eventually distinguish. **Drift:** a
noisy irregular ramp applied to the hidden sluggishness state — configurable
target magnitude (in per-user σ units), onset sampled within a configurable
window and **recorded as ground truth** on the generated user, ramp duration
6–8 weeks with day-to-day jitter; never a per-feature mean shift. **Confounds:**
holiday = a block of absent/thin days then normal return (hidden state
untouched); illness = present but degraded features + reduced usage for ~a
week, then recovery. Confound and drift rules take no detector inputs — the
generator cannot see thresholds, enforced by an import-guard test.

Wire the three real cohorts (stable / drift / confound) with sizes and
durations from `default.yaml` (defaults: 100/50/50 × ~180 days).

### Acceptance criteria

- [ ] Drift users carry ground-truth onset date + magnitude; post-onset hidden-state trajectory ramps with jitter (no clean linear slope — test asserts irregularity).
- [ ] Drift moves multiple correlated features by differing amounts (multi-signal by construction, not per-feature scripting).
- [ ] Holiday users show the dip-then-recover shape: absence/thin block, then post-return distribution statistically matching pre-holiday (loose test).
- [ ] Illness users degrade and fully recover; their hidden state carries no permanent shift.
- [ ] Test asserts `app.synthetic` world/injection modules import nothing from `app.detection` (anti-circularity guard).
- [ ] `evaluate` now runs all three cohorts and reports per-cohort results.

### Blocked by

- Slice 2 (hidden state + presence model to inject into).

---

## Slice 4 — Full metrics, MDD sweep, tune/report seed profiles

**Type:** AFK · **Blocked by:** Slice 3

### What to build

The complete measurement layer per plan §4. FP: % of stable users ever at
Tier 2 and % of user-weeks touching Tier ≥ 1; the same pair for the confound
cohort. TTD: median and p90 days from ground-truth onset to first Tier 2, plus
% detected within 42 days. MDD: regenerate the drift cohort at magnitudes
[0.5, 0.75, 1.0, 1.25, 1.5, 2.0]σ, report detection rate (≤ 56 days) per
magnitude, and derive MDD = smallest magnitude with ≥ 80% detection. Seed
profiles: `--profile tune|report` map to disjoint master-seed namespaces
(tune 0–999, report 10000+) **hard-coded in the harness** — seeds never appear
in YAML. Console table matches the plan's preview shape; JSON report gains
profile, sweep curve, and per-cohort breakdowns.

### Acceptance criteria

- [x] All metric definitions computed exactly as specified in plan §4 (unit tests on tiny hand-built tier timelines with known FP/TTD/user-week answers).
- [x] MDD sweep produces a detection-rate-per-magnitude curve and the derived MDD value.
- [x] `--profile tune` and `--profile report` generate provably disjoint user sets (test: zero seed overlap); report JSON records the profile.
- [x] Seeds are not settable via YAML or flags; attempting so fails.
- [x] All output labeled `detector: stub-zscore-v0`; stub's expected confound failures visibly reported, not hidden.
- [x] Full `evaluate --profile tune` (three cohorts + sweep) completes in well under a minute on a laptop.

### Blocked by

- Slice 3 (drift cohorts with ground-truth onset to measure against).

---

## Slice 5 — Calibration research → `default.yaml` constants

**Type:** HITL · **Blocked by:** Slice 2

### What to build

Replace placeholder constants with researched, plausible values for all 18
metrics: population mean, between-user spread, and daily noise scale for each,
plus loadings, AR coefficient, weekday multipliers, presence-model rates, and
outlier frequency. Each value derived **respecting how the metric is actually
computed** (e.g. `movement_speed_variability` = SD of per-sample px/s speeds;
`movement_count` = gesture episodes bounded by the 350 ms episode gap;
`backspace_rate`/`pause_rate` are per-100-keys; `path_efficiency` =
straight-line ÷ actual in [0,1]) — not just the metric's name. Research is
assistant-supported with the owner in the loop; sources tagged per constant
(researched / design-doc target / assumed). Output: fully commented
`default.yaml` + a constants table with rationale, staged for the slice-7 spec.
Timeboxed: plausible beats perfect; constants are YAML and refinable later
without code changes.

HITL because value choices need the owner's judgment call per metric, and a
generated stable cohort should be eyeballed against his own real captured rows
as a smoke check.

### Acceptance criteria

- [x] Every one of the 18 metrics has mean / between-user spread / daily-noise constants with a comment and source tag in `default.yaml`.
- [x] Values respect each metric's unit and computation (spot-checked against `docs/SCHEMAS.md` field-semantics notes).
- [x] Latent-model knobs (loadings, AR coefficient, weekday multipliers, outlier rate, presence rates) documented the same way.
- [ ] A generated stable user's daily vectors look plausible next to the owner's real captured rows (manual eyeball, findings noted).
- [x] Constants table + rationale captured for the spec (slice 7 consumes it).

### Blocked by

- Slice 2 (the model the constants parameterize must exist; runs parallel to slices 3–4).

---

## Slice 6 — `seed-demo`: synthetic history through real ingestion

**Type:** HITL · **Blocked by:** Slice 3, Slice 5

### What to build

`python -m app.synthetic seed-demo --scenario stable|holiday-dip|drift`:
generate one 120-day history **ending yesterday** for the real
`user_id`/`device_id` the desktop app captures under, and POST it day-by-day to
`POST /v1/ingest/daily-features` over HTTP with the `INGESTION_AUTH_SECRET`
bearer header — the real path, real validation. The three scenarios match the
demo beats: flat baseline; dip-and-recover (no alarm); sustained drift.
Upsert on (user_id, date) makes re-seeding and scenario-switching idempotent.
Fails fast with a clear message if the API is unreachable or the secret is
missing. HITL because verification means running docker compose + the API and
eyeballing the seeded history (and today's live capture appending to it)
through the readback endpoint / M1 dashboard view.

### Acceptance criteria

- [x] Each scenario seeds ~120 days ending yesterday onto the configured real user id via real HTTP ingestion; all rows land in Postgres.
- [x] Re-running (same or different scenario) updates rows in place — no duplicates, no manual cleanup needed.
- [x] Today's row is never written by seed-demo (reserved for live capture); after seeding, a real flush from the desktop app appends today's point alongside the synthetic history.
- [x] Absent days in the scenario produce no row (calendar gaps visible in readback).
- [x] Missing API / bad secret / unreachable DB produce clear, immediate errors.
- [x] Payloads contain only aggregate numerics + identifiers (prohibited-field validation exercised for every seeded day by construction; test asserts payload shape).

Implementation note: automated coverage now verifies history shaping, HTTP
posting, no-today writes, absent-day omission, payload shape, missing-secret,
bad-secret, and unreachable-API failures. The live Docker/Postgres seed plus M1
dashboard/readback eyeball remains the HITL smoke check for the owner.

### Blocked by

- Slice 3 (holiday-dip and drift scenarios need injection).
- Slice 5 (seeded history should look plausible before it becomes the demo surface).

---

## Slice 7 — Docs: synthetic-data spec + TESTING.md + path maps

**Type:** AFK · **Blocked by:** Slice 4, Slice 5, Slice 6

### What to build

`docs/specs/2026-07-XX-synthetic-data.md`: the generator model (latent-state
design and why world-first), the constants table + rationale from slice 5,
presence model, cohort definitions, exact metric definitions (plan §4), the
tune/report seed-split rule, CLI usage, and — verbatim priority — the
**can/cannot-test boundary** from design doc §14a (validates the detector, not
whether real decline looks like this). `docs/TESTING.md`: a short synthetic-
evaluation section stating the boundary and anti-leakage rules, linking to the
spec. Path maps: add `app/synthetic/` to `api/CLAUDE.md` and `docs/README.md`;
touch `docs/CONFIGURATION.md` only if seed-demo introduced new env vars.

### Acceptance criteria

- [x] Spec covers model, constants + sources, cohorts, metrics, seed-split, CLI, and the can/cannot-test boundary.
- [x] `docs/TESTING.md` gains the synthetic-evaluation section with both §14a anti-leakage rules and a link to the spec.
- [x] `api/CLAUDE.md` and `docs/README.md` list the new package and commands.
- [x] A newcomer can run `evaluate` and `seed-demo` from the docs alone.

### Blocked by

- Slices 4, 5, 6 (documents the finished state, not intentions).

---

## Deferred (not in these slices — see plan §8)

The real detector (baselines / Mahalanobis / CUSUM / tier state machine — M3;
only the protocol seam and stub land in M2), threshold tuning itself, dashboard
trend views of the seeded history (M4), `linguistic` feature generation (M6
stretch), `/v1/demo/inject-*` endpoints (M6, will reuse this generator), and
replay-and-perturb of real captured data (roadmap).
