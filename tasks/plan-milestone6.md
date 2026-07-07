# Plan — Milestone 6: Linguistic Capture, Demo Assembly, and Deployment

Status: Draft (ready to build once owner confirms §5 below)
Date: 2026-07-07
Owner: justinwong2
Source: `cognitive-fingerprint-design-doc.md` §16 (M6), §5, §5a, §10, §11; `api/config/detection.yaml`
(`tier2_min_groups=3`, linguistic group `counts_toward_multisignal: true`); `tasks/m3-checkpoint3-freeze.md`;
this planning conversation (2026-07-07)

## 1. Goal

Ship on-device linguistic feature capture as a **required** third AND-gate domain (not the
"stretch, priority 3 of 3" item the original design doc listed it as), plus the pre-existing
M6 deployment/demo-assembly scope. Classic-NLP metrics only; no embedding model, no Python
sidecar, no password-field detection — all explicitly descoped for the hackathon (§3).

## 2. Why the priority order changed from the original design doc

The design doc (§16, M6) files linguistic features as stretch priority (2) behind wedge
features (1), with semantic coherence as priority (3). That ordering predates the M3-rework
Checkpoint 3 freeze. The shipped detector (`drift-detector-v2`, frozen `tasks/m3-checkpoint3-freeze.md`)
requires **`tier2_min_groups=3`** over exactly `{keystroke, mouse, linguistic}`
(`api/config/detection.yaml` feature_groups). Desktop capture through M1–M5 is timing-only
(`desktop/CLAUDE.md`, `src/features/`) — keystroke and mouse exist, linguistic does not.

**Consequence: without linguistic capture, Tier 2 is structurally unreachable in the real
app** — not less sensitive, unreachable, because the AND-gate has only 2 of its required 3
groups. This promotes linguistic classic-NLP features from "differentiation stretch" to
"required for the detector to ever fire outside the synthetic harness." Wedge features and
semantic coherence remain genuinely optional (they are not inputs the frozen tier gate
depends on) and stay stretch-within-stretch (§4.4).

## 3. Locked decisions (this conversation, 2026-07-07)

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | NLP runtime | **Pure JS-native, in the Electron main process.** Use `wink-nlp` (or `compromise`) for tokenization, sentence segmentation, and POS tagging. **No Python sidecar.** | Avoids bundling a Python interpreter + models into the Electron installer, avoids IPC/process-lifecycle management for a second runtime. `wink-nlp` alone covers everything the 5 classic metrics need. |
| 2 | Semantic coherence | **Out of scope for the hackathon build.** Design doc already frames it as the marginal, optional feature (§5a, §13) needing a model; not required by the frozen tier gate (linguistic's other 5 metrics already make the group eligible). | Cuts the one piece of this milestone that needs a model at all. See §5 for a rough time estimate if revisited later. |
| 3 | Password-field exclusion | **Descoped for the hackathon.** No OS accessibility API (`UIA_IsPasswordPropertyId`) integration. Recorded here as a known limitation, not a silent gap. | The demo runs on the presenter's own machine with live-typed demo content (§13 demo script); the real-world exposure of skipping this is low for a hackathon demo, unlike a shipped product. **Must be revisited before any real deployment beyond the demo** — `desktop/CLAUDE.md` states password/sensitive-context exclusion as an invariant; this decision is a documented, temporary exception, not a repeal of that invariant. |
| 4 | Self-correction detection | Needs a **new on-device text buffer**, not just the existing keystroke backspace counter (`backspace_rate_per_100_keys` already exists as a separate keystroke metric and stays unchanged). Self-correction = edits that reach back into an already-committed word/sentence, not in-progress typo fixes. | The linguistic metric is a distinct signal from raw backspace rate (design doc §10 lists them separately); computing it requires knowing word boundaries, which requires the text buffer this milestone adds. |
| 5 | Text lifecycle | Buffer scoped per input field / session; text is tokenized → metrics computed → **buffer discarded immediately**, same immediate-discard pattern as existing session close. Never logged, never uploaded, never held past the metric computation. | Existing invariant (`desktop/CLAUDE.md`, design doc §10/§11); linguistic capture must follow the same discipline keystroke/mouse capture already does. |

## 4. Scope breakdown

### 4.1 Linguistic capture (new, required — promoted from stretch)

- New text-buffering capture path alongside the existing `capture.ts`/`session.ts` timing
  path — needs actual characters, not just keycodes, scoped per input field, wiped on
  commit/session-close.
- `wink-nlp`-based extraction: tokenize → sentence-split → POS-tag.
- Compute the 5 classic metrics from `api/config/detection.yaml`'s linguistic group:
  `idea_density_per_10_words`, `mattr`, `pronoun_noun_ratio`, `mean_sentence_length_words`,
  `self_correction_rate_per_100_words`.
- Roll session-level linguistic aggregates into the daily feature vector exactly like
  keystroke/mouse already do (`src/sync/dayStore.ts`), so the linguistic group is populated
  for the detector's AND-gate.
- Explicitly does **not** implement `semantic_coherence_global` (§3.2) or password-field
  detection (§3.3) — both recorded as known gaps, not silent omissions.

**Done when:** live typing during the demo produces a non-null linguistic feature group in
the daily vector, through the real ingestion path, and the frozen detector's `linguistic`
group can alarm (unit-testable independent of the demo).

### 4.2 Demo assembly (unchanged from design doc §16 M6)

- `POST /v1/demo/inject-drift` and `/v1/demo/inject-holiday-dip` wired to demo buttons;
  demo-mode gating verified.
- Rehearse the four-beat demo script (§13 of the design doc); screenshots/slides for
  calibrating-state and harness metrics.

**Done when:** the four-beat demo script runs end-to-end from a cold app start without
manual intervention.

### 4.3 Deployment (unchanged from design doc §16 M6)

- FastAPI on a small host + hosted Postgres (`DATABASE_URL` swap — SQLAlchemy makes this
  config-only, no migration); email domain verified.

**Done when:** the demo runs on the deployed stack twice in a row without intervention.

### 4.4 Stretch-within-stretch (unchanged priority, genuinely optional)

In priority order, only if time remains after 4.1–4.3:

1. Wedge features (pause-before-content-words, backspace bursts around word retrieval) —
   needs the same text-buffering surface as 4.1, plus a word-frequency lookup.
2. Semantic coherence (embedding-based) — see §5 for a rough time estimate.

## 5. Semantic coherence — rough time estimate if revisited

Not scheduled (§3.2), but sized here in case time allows:

- Getting `transformers.js` (or an equivalent ONNX runtime) running inside the Electron main
  process, with a small local embedding model (all-MiniLM-class, tens of MB) bundled or
  first-run-downloaded: **~0.5 day**, mostly packaging/bundling friction, not math.
- Idle-batch scheduling (design doc §14: embedding must run at idle, not inline with typing) —
  a scheduler that batches accumulated sentences and runs inference off the interaction path:
  **~0.5 day**.
- The embedding math itself (sentence-split, reuse from 4.1's `wink-nlp` pipeline → embed
  each sentence → cosine similarity to the document centroid → one coherence score per
  session/day): **a few hours**, once the above two pieces exist.

**Total: roughly 1–2 focused days on top of an already-working classic-NLP pipeline (4.1).**
This is an estimate, not a commitment — treat it as input to a go/no-go call once 4.1–4.3 are
actually done and remaining time is known.

## 6. Open decisions for the owner

- Confirm §3's five decisions (this file records them as locked from the planning
  conversation, but nothing is committed to code yet).
- Decide whether the password-field-exclusion gap (§3.3) needs to block any deployment
  beyond the hackathon demo itself, and if so, when it gets scheduled.
- Decide whether 4.4's wedge features get attempted at all, given they share the text-buffer
  surface with 4.1 but need additional word-frequency data the linguistic metrics don't.
