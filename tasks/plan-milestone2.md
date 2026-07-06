# Plan — Milestone 2: Synthetic World (Generator + Evaluation Harness)

Status: Ready to build
Date: 2026-07-05
Owner: justinwong2
Source: `cognitive-fingerprint-design-doc.md` §16 (M2), §14a, §13; `docs/SCHEMAS.md`, `docs/TESTING.md`, `docs/API.md`; `tasks/plan-milestone1.md` (M1 complete)

## 1. Goal

Build the component with three jobs — demo data, tuning data, and evaluation — as one
world-first generator plus an evaluation harness. This is the middle layer of the
validation story: *literature validates the signals; synthetic evaluation validates
the detector; clinical validation is future work.*

**Done when:** `uv run python -m app.synthetic evaluate --profile tune` generates the
three cohorts in memory and prints FP rate, time-to-detection, and the
minimum-detectable-drift curve for the stub detector; and `seed-demo` puts 120 days
of synthetic history into Postgres through the real ingestion path.

## 2. Locked decisions (from the M2 grilling session)

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Harness data path | **In-memory harness + separate DB seed script** | Evaluate/tune loops run generator → detector as Python objects: seconds per run, no Docker required, zero contamination of real captured data. Only `seed-demo` touches Postgres, via real HTTP ingestion. |
| 2 | Code location | **`api/app/synthetic/`** | Inside the app package next to `app/detection/`: existing ruff/mypy/pytest cover it, the harness imports the M3 detector directly, and M6's `/v1/demo/inject-*` endpoints can import the generator without dependency inversion. |
| 3 | Feature scope | **`keystroke` + `mouse` + `usage` only (18 metrics)** | Generate exactly what the real pipeline produces today. No `linguistic` group until the M6 stretch lands — don't tune a detector on features production never sends. |
| 4 | Generator model | **Latent-state factor model ("hidden knob")** | Per-user baselines sampled from population priors; a hidden per-day sluggishness state follows an AR(1) process; features = personal baseline × weekday multiplier + loading × state + feature noise. Correlations and tired weeks emerge from shared cause. **Drift is a noisy irregular ramp on the hidden state — never a per-feature mean shift** (§14a anti-leakage rule 2). |
| 5 | Presence model | **Full: absent days, thin days, personal rhythms** | Per-user usage rhythm (weekend skippers vs daily users), random one-off absences. Absent day = no vector at all (as in production); thin day = `usable_day:false`. Holiday = absent/thin block then normal return; illness = present but degraded + low usage, then recovery. "Absence ≠ decline" is only testable if absence exists. |
| 6 | Calibration | **Hand-picked plausible constants, research-assisted, definition-aware** | Population means/spreads/noise per metric chosen with research support, respecting *how each metric is computed* (e.g. `movement_speed_variability` = SD of per-sample px/s; `movement_count` = gesture episodes, not samples; rates are per-100-keys). Every constant documented in the spec with source: researched / design-doc target / assumed. Drift magnitudes stay in per-user σ units. |
| 7 | Metric definitions | **See §4 below — encoded exactly** | FP: % stable users ever at Tier 2 (target 0) + % user-weeks touching Tier 1 (target <5%); same pair for confound cohort. TTD: median + p90 days from onset to first Tier 2, + % detected ≤42 days. MDD: detection-rate curve over ramp sizes [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]σ; MDD = smallest with ≥80% detected within 56 days. |
| 8 | Detector contract | **Streaming protocol + naive z-score stub** | Detector sees one user's days in order, one at a time, no look-ahead — mirrors production and blocks accidental future-peeking in M3. Stub freezes mean/SD on first 21 usable days, then maps a composite z to tiers. Its bad confound numbers are expected and become the M3 motivation slide. |
| 9 | CLI + config | **YAML config, one CLI, code-owned seed profiles** | `config/default.yaml` holds all generator constants and experiment knobs (commented, reviewable — edit → run → read). Entry: `python -m app.synthetic evaluate|seed-demo`. `--profile tune|report` maps to disjoint seed namespaces **hard-coded in the harness, never in YAML**, enforcing §14a rule 1 mechanically. Each run writes a JSON report recording profile + config hash. |
| 10 | Demo seed | **User's real `user_id`, 120 days ending yesterday, 3 scenarios** | `seed-demo --scenario stable|holiday-dip|drift` writes onto the id the desktop app captures under, so today's real typing appends as the live point on the M4 dashboard. Real HTTP POSTs with the ingestion bearer secret; upsert on (user_id, date) makes re-seeding idempotent. |
| 11 | Docs | **New synthetic-data spec + `docs/TESTING.md` section** | Spec carries generator model, constants + rationale, cohorts, metric definitions, seed-split rule, can/cannot-test boundary. TESTING.md gets a short synthetic-evaluation section linking to it (mandated by §14a). |
| 12 | M2 test level | **Focused invariant tests** | Determinism, schema-compat against the real ingestion model, world-shape sanity, metric math on hand-built fixtures, seed-split disjointness, stub unit tests. Generator bugs here would silently corrupt M3 tuning. |

## 3. M2 data flow

```text
config/default.yaml (all constants, commented)
        │  pydantic-validated load (pyyaml)
        ▼
world generator (app/synthetic/)
  per-user priors ─► presence model ─► AR(1) hidden state ─► 18 metrics/day
  ├─ drift injection: noisy ramp on hidden state (known onset, magnitude in σ)
  └─ confound injection: holiday block / illness week rules (never see thresholds)
        │
        ├──────────────── evaluate (in-memory) ────────────────┐
        │   stable(100) · drift(50) · confound(50) × ~180d     │
        │           │ day-by-day stream, no look-ahead         │
        │           ▼                                          │
        │   Detector protocol  ◄── M2: stub z-score            │
        │           │              (M3 real detector plugs in) │
        │           ▼                                          │
        │   tier timeline per user ─► FP / TTD / MDD sweep     │
        │           ▼                                          │
        │   console table + reports/eval_<profile>_<date>.json │
        │                                                      │
        └── seed-demo ──► HTTP POST /v1/ingest/daily-features ──► Postgres
            (real auth, real validation, 120d ending yesterday)
```

**Anti-leakage invariants enforced in code:** confound/drift rules never reference
detection thresholds; `--profile tune` and `--profile report` derive user seeds from
disjoint namespaces (tune: master seeds 0–999; report: 10000+), so tuned-on and
reported-on users can never overlap; seeds are not configurable via YAML.

## 4. Metric definitions (what `evaluate` prints)

- **False-positive rate** (stable cohort; same pair for confound cohort):
  - `% users ever at Tier 2` over the full window — target **0**.
  - `% user-weeks with Tier ≥ 1` — target **< 5%** (stable cohort).
- **Time-to-detection** (drift cohort): days from generated onset to first Tier 2 —
  report **median**, **p90**, and **% detected within 42 days** (4–6 week target).
- **Minimum-detectable-drift:** rerun drift cohort at ramp magnitudes
  [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]σ; print detection rate (≤56 days) at each;
  **MDD = smallest magnitude with ≥ 80% detection**. The curve is the deliverable.

Stub tier rule (placeholder, explicitly not tuned): composite |z| over frozen
21-usable-day baseline, rolling 7 usable days — Tier 1 if > 1.5 sustained 3 usable
days, Tier 2 if > 2.5 sustained 5 usable days. Expected to fail confounds; label all
M2 output `detector: stub-zscore-v0` so numbers are never mistaken for product metrics.

## 5. Task breakdown (ordered)

- **T1 — Package skeleton + config plumbing.** `app/synthetic/{__init__,__main__,config}.py`,
  `config/default.yaml`, pydantic config models, `pyyaml` + `numpy` deps. Types for a
  generated day that **reuse the real ingestion request model** for serialization.
- **T2 — Calibration research → `default.yaml`.** Research-assisted plausible
  population mean/between-user spread/daily noise for each of the 18 metrics,
  derived from each metric's actual computation (not its name). Output: commented
  YAML + a constants table (with source tags) destined for the spec. Timebox: this
  is realism garnish, not a rabbit hole — plausible beats perfect.
- **T3 — World generator core.** Per-user prior sampling, presence model
  (rhythms, absences, thin days), AR(1) hidden state, weekday/weekend structure,
  outlier days, feature emission with loadings + per-feature noise. Deterministic
  per (master seed, user index).
- **T4 — Drift + confound injection.** Noisy irregular ramp on the hidden state
  (configurable magnitude σ / onset window / duration); holiday step-dip-recover;
  illness week (degraded features + reduced usage, recovery). Rules take no
  detector inputs.
- **T5 — Detector protocol + stub.** `Detector` protocol (`start_user`,
  `observe_day → TierState`); stub z-score implementation per §4; lives beside the
  future `app/detection/` real implementation's seam.
- **T6 — Evaluation harness.** Cohort orchestration, day-streaming, tier timelines,
  metric computation (§4), MDD sweep, tune/report seed profiles, console table,
  JSON report to `api/reports/` (gitignored).
- **T7 — `seed-demo` command.** Generates one 120-day history ending yesterday for
  the configured real user_id/device_id; three `--scenario` variants
  (stable / holiday-dip / drift); POSTs day-by-day via httpx with
  `INGESTION_AUTH_SECRET`; requires API + Postgres up; idempotent via upsert.
- **T8 — Tests.** Determinism (same seed ⇒ identical cohort); schema-compat (every
  generated day validates through the real `DailyFeatureVectorRequest`); world-shape
  sanity (onset honored, correlated features correlate, holiday users recover,
  presence gaps exist); metric math on tiny hand-built fixtures with known answers;
  tune/report disjointness; stub unit tests. Respect the 80% coverage gate.
- **T9 — Docs.** `docs/specs/2026-07-XX-synthetic-data.md` (generator model,
  constants + rationale, cohorts, metric definitions, seed-split rule,
  can/cannot-test boundary); short synthetic-evaluation section in
  `docs/TESTING.md` linking to it; add `app/synthetic/` to `api/CLAUDE.md` and
  `docs/README.md` path maps.

## 6. Doc updates required by M2

- `docs/TESTING.md` — synthetic evaluation section (can/cannot boundary, §14a rules).
- `docs/specs/2026-07-XX-synthetic-data.md` — new spec (T9).
- `api/CLAUDE.md`, `docs/README.md` — structure/path updates.
- `docs/CONFIGURATION.md` — only if seed-demo needs new env vars (expected: reuses
  `INGESTION_AUTH_SECRET` + API base URL).

## 7. Risks & mitigations

- **Generator-realism rabbit hole.** Timebox T2/T3; the harness targets, not
  aesthetic realism, define done. Constants are YAML — refinable later without code.
- **Stub metrics misread as product metrics.** Every report labeled
  `stub-zscore-v0`; spec states the stub exists to prove the harness measures.
- **Circularity creep.** Injection rules and generator constants must never import
  from or reference detector/threshold code; enforced by a test asserting
  `app.synthetic.world` has no imports from `app.detection` (stub lives in
  `app/synthetic/stub_detector.py`, harness wires them together).
- **numpy/pyyaml enter API runtime deps.** Acceptable: M6 demo endpoints will need
  the generator in-process anyway. Revisit extras-split only if image size matters.
- **seed-demo needs live stack.** Documented requirement; fails fast with a clear
  message if API is down or the secret is missing.

## 8. Explicitly OUT of scope for M2 (do not build)

- The real detector: baselines, Mahalanobis, CUSUM, tier state machine (M3 — only
  the protocol seam and stub land now).
- Dashboard/trend views of seeded history (M4).
- `linguistic` feature generation (M6 stretch, if ever).
- `/v1/demo/inject-*` API endpoints (M6 — they will reuse this generator).
- Threshold tuning itself (M3 activity; M2 only builds the machinery).
- Replay-and-perturb of real captured data (logged as roadmap garnish).

## 9. Roadmap items logged during planning (don't lose these)

- Optional sanity pass: compare generated stable-user distributions against the
  owner's real captured rows once a few weeks of real history exist.
- Replay-and-perturb generator mode seeded from real capture data.
- If M6 linguistic stretch lands, extend the generator with a `linguistic` group and
  re-run calibration for those 8 metrics.
