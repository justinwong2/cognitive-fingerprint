# Plan — Milestone 3: Detection Engine

Status: Ready to build
Date: 2026-07-06
Owner: justinwong2
Source: `cognitive-fingerprint-design-doc.md` §16 (M3), §9, §6, §7; `tasks/plan-milestone2.md`
(M2 complete); `docs/specs/2026-07-05-synthetic-data.md`; `api/app/synthetic/detector.py`
(protocol seam)

## 1. Goal

Build the scientific core: a real drift detector replacing `stub-zscore-v0` behind the
existing streaming `Detector` protocol, tuned honestly against the M2 harness. Frozen
personal baseline → direction-aware per-feature CUSUM + Mahalanobis composite →
sticky tier state machine with recovery-reset and episode bookkeeping.

**Done when:** with the tuned config frozen into `api/config/detection.yaml`, a single
`uv run python -m app.synthetic evaluate --profile report` run shows Tier 2 firing on
the drift cohort within the 4–6 week target, zero Tier 2 on the stable and confound
cohorts, and the metrics slide (real detector vs stub) is produced from that one run.

## 2. Locked decisions (from the M3 grilling session, 2026-07-06)

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Where the detector runs | **Shape A: pure in-memory library** in `api/app/detection/`, implementing the existing `Detector` protocol; harness is the only caller | M3 "done when" is harness-based; keeps the tune loop at seconds per iteration; API/DB wiring lands as M4's first slice when the dashboard defines what it reads. Demo user has no tier state in Postgres until M4 — nothing displays it yet. |
| 2 | Baseline & covariance | **21 usable days frozen (default), shrinkage toward the diagonal**: `Σ_used = (1−α)·Σ_observed + α·diag(Σ)`, `covariance_shrinkage` knob (default ~0.5) | 18×18 covariance from 21 days is near-singular; a trustworthy raw estimate needs 90–180 days (product-hostile: dead time, frozen-baseline contamination). Shrinkage keeps damped correlations ("unusual combinations count more") without the noise blow-up. `baseline_usable_days` stays a knob; sweep 21/28/42 once on the tune profile to confirm. |
| 3 | CUSUM direction | **One-sided, in the literature-known "worse" direction per feature**; z-scores sign-flipped so positive = worse; 18-row direction table with source tags (`researched` / `design-doc` / `assumed`); `direction: both` two-sided fallback for genuinely ambiguous metrics; allowance k = 0.5 | All statistical power aimed at the change we care about; structurally cannot alarm on improvement. Direction table is a first-class reviewable artifact in the YAML, same convention as M2 calibration constants. |
| 4 | Tier rule | **Tier 1 = composite CUSUM in alarm. Tier 2 = composite CUSUM in alarm AND ≥2 groups drifting.** Group drifting = ≥2 of its metrics in CUSUM alarm. **`usage` excluded from the multi-signal count** (per-group `counts_toward_multisignal` flag) | Fuse-then-detect (composite) and detect-then-fuse (K-of-N groups) combined per design doc §9. With usage excluded, Tier 2 multi-signal = keystroke AND mouse — two independent motor modalities agreeing; usage still feeds the Mahalanobis composite but can never be a confirming signal (§6.3). Linguistic group slots in later by flipping a flag. |
| 5 | Recovery logic | **Recovery-reset, streaming-native** (no PELT/retrospective segmentation): composite z within `recovery_band` (±0.5) for `recovery_days` (7) consecutive usable days → reset all CUSUMs to zero, demote to Tier 0, close the episode | Achieves the *effect* of retroactive exclusion: the dip's accumulated evidence is erased so later real drift starts clean. Firing *during* a dip is prevented by the Tier 2 threshold/sustain tuned to the 4–6-week timescale — the confound cohort measures exactly this. A dip that never recovers is indistinguishable from decline **by design**. |
| 6 | Tier dynamics | **Sticky tiers: only legal transitions are 0→1→2 and any→0 (recovery-reset is the sole demotion path).** Episode bookkeeping in M3 (open on leaving Tier 0; record max tier; close on recovery). Notification dedup/cooldown deferred to M5, keyed on episodes | Recovery-reset doubles as hysteresis — high bar to enter, qualitatively different bar to leave; no flickering, no 2→1 half-recoveries to explain. Episodes are the identity M5 dedups on (one caregiver email per episode reaching Tier 2). |
| 7 | Detector output | **Enriched `DetectionResult` extending today's `TierState`**: tier, composite score, per-group drift status, per-feature CUSUM levels, open episode | Harness only reads `.tier` (backward-compatible); M4 dashboard copy and M5 alert copy need the *why*, not just the number. |
| 8 | Tuning workflow | **Fix most knobs at defensible conventions; tune ~4** (per-feature h, composite h, sustain days, shrinkage α) via a `--set key=value` override flag on `evaluate`; prefer plateau configs over peaks; **`--profile report` runs exactly once per frozen config** | Grid-searching ten knobs overfits to the generator (§14a trap). `--set` makes sweeps scriptable with the existing JSON-report trail. Re-running report until numbers look good would silently convert the report cohort into a second tune cohort. |
| 9 | Code & config ownership | **`app/detection/` package** (layout in §5); **`Tier`/`TierState`/`Detector` protocol move to `app/detection/types.py`** and synthetic imports from there; detection thresholds in **`api/config/detection.yaml`** + pydantic model in `app/detection/config.py`, never in the synthetic YAML | Production types can't live in the synthetic package (M4/M5 consume them). The anti-leakage test still guards the import that matters: `app.synthetic.world` never imports `app.detection`. Stub stays untouched as the comparison reference. |
| 10 | Composite CUSUM reference | **Empirical, in-sample**: after freezing, score the 21 baseline days themselves → per-person mean/SD of quiet-day Mahalanobis distance → z-score subsequent days' D against it → same one-sided CUSUM class | Per-person even for "what's a normal distance"; reuses `cusum.py` with zero special-casing. In-sample bias makes baseline distances flatteringly small — a small, conservative-direction bias absorbed by tuning h; documented in the spec. Theoretical χ² reference rejected: shrinkage + non-Gaussian world make it systematically wrong. |
| 11 | Test philosophy | **Tests validate mechanics with injected fixture configs; never effectiveness of the tuned setup.** No test reads `detection.yaml`; no CI assertion on detection rates | The owner tunes the detector; retuning must never break tests. Effectiveness numbers come only from harness reports labeled with profile + config hash. The "did my retune break something?" check is rerunning `evaluate --profile tune`. |

## 3. M3 data flow

```text
api/config/detection.yaml (thresholds, direction table, all knobs — commented, source-tagged)
        │  pydantic-validated load (app/detection/config.py)
        ▼
DriftDetector (app/detection/detector.py, implements Detector protocol)
  per user, streaming, no look-ahead:
  ├─ baseline.py   collect 21 usable days ─► freeze means/SDs + shrunk covariance
  │                (also: in-sample composite reference — mean/SD of baseline-day D)
  ├─ scoring.py    daily z-scores ─► direction-corrected z ─► Mahalanobis D ─► composite z
  ├─ cusum.py      18 per-feature one-sided CUSUMs + 1 composite CUSUM (same class)
  └─ tiers.py      group aggregation (≥2 metrics ⇒ group drifting)
                   tier rule (T1 = composite alarm; T2 = + ≥2 eligible groups)
                   sticky transitions ─► recovery-reset ─► episode open/close
        │
        ▼
DetectionResult (tier, composite, group status, cusum levels, episode)
        │
        ▼
M2 harness (unchanged protocol) ─► FP / TTD / MDD ─► reports/eval_<profile>_<date>.json
   --set key=value overrides ──► sweep loops ──► frozen detection.yaml ──► ONE report run
```

Thin/absent days never feed the baseline, the CUSUMs, or the recovery counter
(the stub set this precedent; the harness already emits them).

## 4. Structural conventions vs tuned knobs

Fixed by convention (changing these is a design change, not tuning):

- CUSUM allowance k = 0.5
- `group_alarm_min_metrics` = 2; `tier2_min_groups` = 2; usage ineligible for multi-signal
- `recovery_band` = 0.5; `recovery_days` = 7 usable days
- Transition invariant (0→1→2, any→0)

Tuned on the harness (the ~4-knob sweep):

- Per-feature CUSUM alarm threshold `h_feature`
- Composite CUSUM alarm threshold `h_composite`
- Tier sustain days (tier1 / tier2)
- `covariance_shrinkage` α

One-off sensitivity sweep (then leave at default unless it clearly wins):
`baseline_usable_days` ∈ {21, 28, 42} — expected result: modest FP gains, direct
time-to-detection cost; record the outcome in the spec either way.

## 5. Task breakdown (ordered)

- **T1 — Type move + package skeleton + config plumbing.** Create `app/detection/`
  (`types.py`, `config.py`); move `Tier`/`TierState`/`Detector` protocol from
  `app/synthetic/detector.py` to `types.py`; add `DetectionResult`; update synthetic
  imports; `api/config/detection.yaml` + pydantic models with every knob from §2/§4,
  commented and source-tagged. Full existing suite (incl. anti-leakage test) stays green.
- **T2 — Baseline freeze.** `baseline.py`: usable-day collection, frozen means/SDs
  (SD floor), shrunk covariance + inverse, refuses to score pre-freeze. Hand-computed
  fixture tests (tiny 2–3 metric matrices; α=1 collapses to diagonal exactly).
- **T3 — Scoring + direction table.** `scoring.py`: per-feature z, direction
  correction, Mahalanobis D, in-sample composite reference. The 18-row direction
  table lands in `detection.yaml` with source tags (spec content as much as config).
  Table-driven sign tests; hand-computable 2×2 Mahalanobis case.
- **T4 — CUSUM.** `cusum.py`: one-sided accumulator (two-sided variant for
  `direction: both`), drain at k, alarm at h, reset. Crafted-sequence tests:
  steady small drift crosses; noise drains; step-dip builds then drains; reset zeroes.
- **T5 — Tiers, recovery, episodes.** `tiers.py`: group aggregation, tier rule,
  sticky transitions, recovery-reset wiring (resets CUSUMs, closes episode), episode
  bookkeeping. Property-style test: random score sequences never produce an illegal
  transition. Edge cases: user never reaching baseline stays Tier 0 forever; thin
  days skipped everywhere; unknown metric groups ignored, known-but-missing metrics
  fail loudly.
- **T6 — DriftDetector assembly.** `detector.py` wires T2–T5 behind the protocol;
  `name = "drift-detector-v1"`. Harness gains detector selection (real detector
  default, `--detector stub` for the comparison runs); reports record detector name +
  detection-config hash alongside the existing world-config hash.
- **T7 — `--set` overrides.** Dotted-path overrides on `evaluate` reaching both the
  world config and `detection.yaml` values; recorded in the JSON report. This is the
  sweep mechanism — no dedicated tuner.
- **T8 — Tuning campaign (owner-driven).** Sweep the four knobs on `--profile tune`;
  one-off `baseline_usable_days` sweep; pick a plateau config; freeze into
  `detection.yaml` with a comment naming the sweep; run `--profile report` **once**;
  produce the metrics slide (FP / TTD / MDD, real vs `stub-zscore-v0`).
- **T9 — Docs.** `docs/specs/2026-07-06-detection-engine.md` (algorithm end-to-end in
  plain language, direction table + sources, tier rules, recovery semantics, tuning
  discipline incl. report-once rule, caveats: in-sample composite bias, shrinkage
  rationale, non-recovering dip ≡ decline by design). `docs/TESTING.md` detection
  section (mechanics-vs-effectiveness split). Path maps: `api/CLAUDE.md`,
  `docs/README.md`. `docs/CONFIGURATION.md`: detection thresholds are file-based
  config, not env vars.

## 6. Doc updates required by M3

- `docs/specs/2026-07-06-detection-engine.md` — new spec (T9).
- `docs/TESTING.md` — detection testing philosophy section.
- `api/CLAUDE.md`, `docs/README.md` — `app/detection/` contents + `api/config/detection.yaml`.
- `docs/CONFIGURATION.md` — note on file-based detection config.

## 7. Risks & mitigations

- **Overfitting to the synthetic world.** Few tuned knobs, plateau-over-peak rule,
  report-once discipline, structural conventions not tunable. The judge-facing claim
  stays "synthetic evaluation validates the detector," never "these rates transfer
  to reality."
- **Targets unreachable at any threshold** (e.g., zero confound Tier 2 forces TTD
  past 6 weeks). That is a *finding*, not a tuning failure: revisit structure
  (sustain days, recovery params) as an explicit design change; the MDD curve
  documents what the detector genuinely cannot see.
- **Type move breaks M2 code/tests.** Mechanical refactor in T1 with the full suite
  as the gate before any new behavior lands.
- **Shrinkage still leaves an ill-conditioned inverse for some users.** SD floor
  already guards variances; add a conservative lower bound on α (never below ~0.1)
  and a condition-number assertion in `baseline.py` tests.
- **In-sample composite reference bias.** Known, small, conservative-direction;
  absorbed by `h_composite` tuning; documented in the spec.

## 8. Explicitly OUT of scope for M3 (do not build)

- Detection-on-ingest, baseline/tier persistence to Postgres, dashboard reads (M4).
- Notification dedup/cooldown/email suppression (M5 — episodes are M3's contribution).
- Linguistic feature group (M6 stretch; slots in via direction table + group flag).
- Guarded slow baseline adaptation (design doc roadmap; baseline stays frozen).
- One-class models — isolation forest / one-class SVM / autoencoder (§9b optional
  flavour; Mahalanobis + CUSUM is the MVP).
- Retrospective change-point segmentation (PELT etc.) — recovery-reset covers it.
- CI assertions on detection effectiveness (decision #11).

## 9. Roadmap items logged during planning (don't lose these)

- Record the `baseline_usable_days` 21/28/42 sweep outcome in the spec even if the
  default survives.
- If M6 linguistic lands: add the group to the direction table, flip
  `counts_toward_multisignal`, re-run the tuning campaign for the new vector width.
- Isolation forest as an optional second opinion behind the same protocol (cheap
  add-on, only if time after M6 stretch goals).
- Guarded slow baseline adaptation (fold unflagged days in with a long time
  constant) — production roadmap, pairs with the frozen-baseline limitation.
