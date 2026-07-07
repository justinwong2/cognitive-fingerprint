# Cognitive Fingerprint — Design & Decision Document

*Passive behavioural monitoring for early cognitive-change signals.*
*Working design doc — consolidates research, agreed decisions, and open questions. Hackathon build.*

---

## 0. How to read this document

This is a living design doc, not a spec. It captures three things, clearly separated:

- **AGREED** — decisions we've settled on.
- **EVIDENCE** — what the research does and doesn't support (with the honest caveats).
- **OPEN** — things still to decide, tagged with who/when where known.

The single most important framing to internalise before anything else: **this is not a diagnostic and not a supervised classifier. It is an unsupervised, per-person drift detector that surfaces an early *signal* worth a human conversation.** Almost every design choice below follows from that one sentence.

---

## 1. One-line concept

A passive desktop application that silently learns an individual's personal "cognitive fingerprint" — how they type, move the mouse, and write — builds a personal baseline over time, and quietly flags sustained drift from that baseline as an early signal of cognitive change, delivered to the user and (opt-in) a trusted family member via a dashboard and notifications.

---

## 2. Problem & significance (pitch context)

- Early cognitive decline commonly goes undetected for years; the diagnosis gap is worst precisely at the **early stage** we target.
- Existing detection requires clinical visits, formal tests, or active self-reporting — all of which add friction, stigma, and delay.
- People already leave a rich behavioural trail every time they use a computer, and several of those signals are research-validated markers of cognitive change. The tool asks the user to do nothing new — it listens.

**Singapore framing (use this instead of global 55M figure):**
- WiSE 2023 (IMH): dementia prevalence ~8.8% among those aged 60+, roughly **74,000 people** in 2023; projected to reach **~152,000 by 2030**.
- Singapore is projected to become a **"super-aged" society by 2026**.
- Undiagnosed dementia fell from 70.6% (2013) to 51.5% (2023) — real progress — **but** a 2026 analysis found the improvement was driven by moderate-to-severe cases; **early-stage diagnosis still shows gaps.** That is exactly our window.
- ~73% of dementia caregivers in Singapore are children/children-in-law of the person — which is why the **adult-child caregiver loop** resonates locally.

> Framing note: do **not** claim "nobody has done this." That's false (see §4). Claim the specific, defensible gap: consumer-facing, multi-signal, family-facing, non-diagnostic.

---

## 3. The three core arguments (why passive)

1. **Non-invasive** — no wearable to charge, no app to open, no form to fill. Install once, then it's silent.
2. **Easy to adopt** — a single install; a family member or the individual can set it up in minutes.
3. **No routine change** — works precisely *because* it requires no new behaviour. The signal comes from what people already do.

---

## 4. Market landscape & differentiation

### The reality: the space is more crowded than first assumed

| Player | What it is | Modality | Consumer? | Regulatory |
|---|---|---|---|---|
| **NeuraMetrix** (closest competitor) | Software installed on a Windows PC; passively analyses **typing cadence inconsistency** during normal typing | Passive, keystroke-only | **No** — sold via clinicians / pharma trials / research | FDA **Breakthrough Device** designation for Parkinson's; **NOT** FDA-cleared, **NOT** CE-marked as a diagnostic |
| **Neurocast / Neurokeys** ("Neurotype") | Smartphone keyboard capturing keystroke dynamics | Passive, keystroke, mobile | Mostly research | Research-stage |
| **Altoida** | 10-min self-administered AR/tablet assessment | **Active test** | Clinic | Regulated device track |
| **Linus Health** | 3-min digital clock-and-recall test in physician's office | **Active test** | Clinic | Regulated |

### How NeuraMetrix works (know this cold)

Three parts: (1) a **TC application** installed on a Windows PC that runs in the background and captures ~10,000 keystrokes/day (timing only, never content); (2) a **server** that computes their signature "inconsistency" score (SINCOR); (3) an **online dashboard** showing a line graph over time (flat/low = healthy; upward trend = worsening; high fluctuation = poorly regulated). Their key metric is **variability/inconsistency, not speed** — a useful lesson: variability self-normalises across people.

**Their status, accurately:** commercial but **narrow** — they went to market only in the regulated clinical/research/pharma B2B lane, not consumer, and are not a cleared diagnostic after ~13 years. The reason is the brutal cost/time of clearing a novel diagnostic device. That is simultaneously their moat and their millstone — and it's why the consumer lane is open.

### Our differentiation (AGREED)

1. **Consumer-facing & non-diagnostic** — we sidestep the decade-long regulatory slog by being an early-*signal* / wellness / "worth-a-conversation" tool, not a diagnostic. This is our speed advantage **and** our ceiling (we cannot advertise diagnostic accuracy).
2. **Multi-signal fusion** (keystroke + mouse + linguistic + light session) — framed as **robustness**, not "more features." Any single signal is noisy and confoundable; fusion makes the flag reliable. NeuraMetrix is essentially single-modality (typing cadence).
3. **The caregiver loop** — email-in, alerts-out to a remote family member, plus on-screen alerts, gated by confidence. Nobody above leads with the adult-child relationship.
4. **Privacy-by-design** — timing + on-device linguistic processing; only anonymous numeric features ever leave the device.
5. **Our wedge feature:** signals that **fuse timing with content** (e.g. pause duration before content/low-frequency words; backspace bursts around word retrieval). These capture the word-finding deficit central to early decline, and a pure-timing competitor structurally cannot see them.

---

## 5. The validated signals & research basis (EVIDENCE)

All signals below are literature-validated **as markers** — mostly in small and/or older-cohort studies, several using directed tasks rather than passive use. Cite them for signal validity; do not overstate them as diagnosis.

| # | Signal | Paper | What it found | Honest caveat |
|---|---|---|---|---|
| 1 | Keystroke + linguistic | Vizer & Sears (2011/2015) — https://link.springer.com/chapter/10.1007/978-3-642-25364-5_34 | Combined keystroke+linguistic reached **77.1% acc / AUC 0.80** for pre-MCI, **beating keystroke-timing alone (68.6%)** and linguistic alone (60%) — combining helped | Small older-adult sample (~21 NC / 17 PreMCI); the combined gain **relies on on-device text access** for the linguistic features. Verified 2026-07-06 (earlier draft wrongly said keystroke alone ≈77% and that combining didn't help). |
| 2 | Keystroke dynamics (review) | Systematic review, Nature Sci Reports 2022 — https://www.nature.com/articles/s41598-022-11865-7 | Keystroke dynamics viable as digital biomarkers (PD, MCI); accuracy rises with age/disease duration | Quality of evidence rated **moderate**; longitudinal monitoring still unproven. |
| 3 | Mouse movement | Seelye et al. 2015 (ORCATECH/ISAAC) — https://alz-journals.onlinelibrary.wiley.com/doi/10.1016/j.dadm.2015.09.006 | MCI = **fewer** mouse moves (p<.01), **more variable, less efficient, longer pauses** (p<.05) | Exploratory; small (42 vs 20); one week of data. |
| 4 | Mouse movement (ML) | Yamada et al. 2022 — https://www.sciencedirect.com/science/article/pii/S235291482200257X | **80% accuracy** distinguishing MCI from HC from seconds of mouse movement | Movement was during a **Trail-Making Test** (a *directed task*), **not** passive use. Not evidence for passive mouse detection. |
| 5 | Session frequency / variability | Kaye et al. 2014 — https://alz-journals.onlinelibrary.wiley.com/doi/pdfdirect/10.1016/j.jalz.2013.01.011 | 230,000+ sessions, 113 users, 36 mo: MCI used computer **fewer days**, **greater day-to-day variability**; **no baseline difference** (signal is longitudinal) | Mean age **85** (far older than our target); a 2021 follow-up **partially failed to replicate**. This validates the personal-baseline approach but is our **weakest, most confoundable** signal. |
| 6 | Combined computer-use behaviours | Stringer et al. 2018 — https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6033108/ | Impaired users showed **more frequent pauses, slower typing, higher mouse-click ratio**; tied to memory scores | Small (20 vs 24); cross-sectional; **semi-directed tasks**, not fully passive. |

**Single most quotable finding (put on a slide):** Kaye found **no difference at baseline** — the signal only emerged *within each person over time*. That is what validates a personal-baseline / drift approach over population norms.

### Keystroke primitives (reference)
- **Hold/dwell time** — how long one key is held (press→release of same key). More finger-mechanics.
- **Flight time/latency** — the in-air gap between keystrokes (release→press). Reflects planning/processing speed → **more cognitively informative**; flight time discriminated MCI better than hold time in the smartphone study. Use flight-time **mean and variability**.

### Useful linguistic (NLP) features — mostly cheap classic NLP
- **Idea/propositional density** — ideas per words. One of the most robust markers (Nun Study). Lower = concerning.
- **Lexical richness** — type-token ratio, moving-average TTR, vocab size. Shrinks with decline.
- **POS shifts** — ↑ pronoun & verb rate, ↓ noun rate (word-finding → "it/thing" substitution).
- **Syntactic complexity** — sentence length, clause embedding. Simplifies.
- **Word-finding markers** — indefinite terms, fillers, circumlocutions, self-corrections, repetition/perseveration.
- **Semantic coherence / topic drift** — needs embeddings (the one place a small local model earns its keep). See §5a for how this is computed.

---

## 5a. Semantic coherence explained (EVIDENCE + method)

Two distinct senses of "drift" — keep them separate:

1. **Topic drift *within* a piece of writing** (what embeddings measure). Early decline erodes *global coherence*: sentences hang together less tightly, more tangentiality/circling. To measure this you must know what each sentence *means*, not just its words. An **embedding model** turns each sentence into a vector such that similar meanings land near each other. Method:
   - Split a sample into sentences → embed each (v₁…vₙ).
   - **Local coherence** = mean cosine similarity between *consecutive* sentences.
   - **Global coherence** = mean cosine similarity of each sentence to the document centroid.
   - Low coherence = tangential/disorganised writing.
2. **Longitudinal drift of that coherence score** (what the whole system does). Coherence is then just one more feature tracked per person over weeks, using the same baseline/z-score/CUSUM machinery as everything else.

**Why a model, and why local:** meaning isn't recoverable from surface statistics (word counts / POS / TTR can't tell "dog ran" ≈ "canine sprinted"). Embeddings encode meaning geometrically. It must run **on-device** — content never leaves. Note: an **embedding model is tiny and is not a generative LLM** (e.g. all-MiniLM / bge-small / gte-small / EmbeddingGemma — tens–hundreds of MB, CPU, ms-scale). Coherence is the **only** linguistic feature that needs a model at all; everything else is classic NLP. So it's the *marginal* feature — ship classic NLP for MVP, add the embedder for coherence if time (it's cheap enough that we likely can).

---

## 6. Sensing & detection philosophy (AGREED)

These are the settled principles that make the system robust.

1. **Personal baseline only.** The system emits **deviation from the person's own baseline**, never an absolute "cognitive score," never cross-person comparison. This is what makes low-education / ESL users safe (a low-but-*stable* baseline is fine; we flag drift *from it*) and is a clean ethics/privacy stance.
   - Consequence: a **baseline-establishment window** is required before detection can begin. **(AGREED):** default **21 usable days** (spans weekday/weekend routine variation twice; enough data for a stable mean/SD/covariance), hard minimum 14. During the window the app shows a **"learning your rhythm"** calibrating state — progress indicator ("day 9 of 21"), live per-session stats, but no trend and explicitly no detection: "we don't look for changes until we know your normal" (which doubles as pitch copy for why the personal-baseline approach is credible). The caregiver view shows the same calibrating state; set that expectation in the invite email. For the demo this state can be a screenshot/slide beat, not a built flow. **(UPDATE 2026-07-07, M4):** the shipped detector config (`api/config/detection.yaml`, frozen at the M3 rework) uses **`baseline_usable_days: 42`**, not 21 — the whitened/pooled v2 detector needs the longer window for a stable covariance estimate. All runtime behavior and user-facing calibrating copy ("day N of 42") read the value from the config/dashboard model; the 21-day (min 14) figure in this paragraph is the original design intent, superseded by the tuned config.
   - Consequence: the baseline is **frozen for MVP (AGREED).** A naive rolling baseline absorbs the very drift we detect — each day gets compared to a "normal" that already contains last month's deterioration, and CUSUM needs a fixed reference to accumulate small deviations against. The production fix is **guarded slow adaptation**: fold a day into the baseline only if it was *not* flagged, with a very long time constant — so the baseline can follow benign change (aging motor speed, new keyboard, new job) but structurally cannot follow flagged drift. Roadmap, not MVP.
   - Consequence: we are structurally **blind to decline that predates enrollment** — we only catch change from the install point.
2. **In-session behavioural dynamics are the backbone.** Keystroke, mouse, and linguistic features are only measured *while the person is actually using the machine*. A two-week trip = "no data for two weeks," never "declined for two weeks." **Absence cannot masquerade as decline.** This neutralises most session confounds for free.
3. **Session frequency is low-weight and confound-prone** — a secondary signal at most.
4. **Missing data is handled as missing (AGREED — plumbing descoped for MVP):**
   - *Principle (kept):* filter no-/low-usage days out of the behavioural trend; a minimum-volume threshold per session/day before trusting features (thin days are *noisy*, worse than absent); keep the missingness pattern itself as a separate low-weight channel.
   - *Hackathon scope (AGREED, updated):* the demo uses **synthetic data generated as clean, usable days**, so the min-volume threshold, thin-day filtering, and missingness side-channel are **not built for the MVP** — listed as a limitation / future work. The *principle* (absence ≠ decline) still holds because synthetic gaps simply aren't generated. This is **distinct from** the change-point/recovery logic in §6.5, which we keep.
5. **Change-point vs slope.** Travel/illness → abrupt step down that *reverts*; decline → slow monotonic trend. Detect change-points; if a dip **recovers to baseline**, retroactively label it a confound and exclude it. Only **non-recovering, sustained** drift counts. (Doubles as false-positive control.) **KEPT** — great demo beat and a real differentiator ("we don't false-alarm on your holiday").
6. **Model the shape of the routine, not the count.** A trip shifts the whole daily/weekly pattern coherently; decline *fragments* the structure. Harder to fool than raw counts. **KEPT** — operates at the week/month scale, matching the month-by-month dashboard.

---

## 7. Specificity vs sensitivity & alert tiers (AGREED)

Quick definitions (since binary is the usual reference point): **sensitivity** = of people who *are* declining, the fraction we flag (catch true cases). **specificity** = of people who are *not* declining, the fraction we correctly *don't* flag (avoid false alarms). In a single-threshold binary system these trade off directly. The tiered design escapes the *pure* trade-off with one insight: **the cost of a false positive depends on what the alert makes someone do.** So we attach escalating thresholds to actions of escalating cost.

We want **both**, and the time dimension lets us get both without a pure tradeoff:

- **Persistence filtering** — real decline is progressive and persistent; noise is transient and reverts. Alert only on drift sustained across N weeks with a consistent trend → kills false positives without losing true cases. (Costs some detection latency — fine here, decline is slow.)
- **Multi-signal confirmation** — escalate only when several independent signals drift together.

**Tiered response** (sensitivity and specificity live at different tiers):

| Tier | Condition | Confidence | Action |
|---|---|---|---|
| 0 | Mild/early drift | Low (sensitive) | Nothing sent; logged internally, keep watching (high sensitivity, zero social cost) |
| 1 | Moderate, sustained | Medium | Soft line in the weekly digest; no alarm |
| 2 | Strong, sustained, multi-signal | High (specific) | The "worth getting checked" alert to family (high specificity reserved for the high-cost action) |

**On Tier 0 (why it's a tier at all):** Tier 0 is a *state*, not an *action* — "we detect a faint signal but choose not to surface it." It earns its place for two reasons: (1) it's the **accumulator** — a Tier-0 signal that *persists* across weeks is exactly what escalates to Tier 1/2 via persistence filtering, so it must be represented internally even though nothing is sent; (2) it documents the sensitive end of the design (we catch weak/early signals; we just don't act yet). **Display decision (AGREED, updated):** Tier 0 sends *nothing* to anyone; the dashboard (shared by user and caregiver — §11) reflects it only as the quiet trend line (the raw steadiness score moving) with no alarming language — which is also what makes the demo legible, since it's the visible "system is watching" runway before any alarm fires.

**Principle for the pitch:** the acceptable error tradeoff is set by *what the alert makes someone do*. Our positive outcome is "consider a check-up" — low-harm, reversible — so we lean sensitive at low tiers and reserve strict specificity for the tier that actually worries a family. Bias overall toward avoiding false alarms in the family context (a false "your mum may be declining" erodes trust fast) — but never at the cost of silently missing true, sustained, multi-signal decline.

**Other tier inputs we can consider (OPEN):** deviation magnitude (σ / Mahalanobis distance), trend monotonicity/consistency, count of features drifting, a continuous concern score mapped to tier ranges (instead of hard cutoffs), hysteresis (a higher bar to *enter* a tier than to *leave* it, to stop flickering), and cool-down/dedup on Tier 2.

**Tiers gate the push, not the pull (AGREED — supersedes the earlier "invisible to family" leaning):** the caregiver sees the **same dashboard as the user at all times** (§11); the tiers gate *notifications* — the escalating-cost actions. Visibility is always-on symmetric transparency; alerts escalate by confidence. The two remain coherent: the dashboard is transparency, the tiers are escalation.

**Alert channels (AGREED):**

- **Tier 1** — one soft line added to the (unconditional — §11) weekly digest email to the user, e.g. "typing rhythm has been a bit more variable than usual these past two weeks — nothing conclusive, we're keeping an eye on it." Nothing pushed to the caregiver beyond the shared dashboard.
- **Tier 2** — a styled email to the **caregiver** (content in §7a), plus a **gentle desktop notification to the user** (Electron `Notification` API, fired on next sync): "We've noticed some changes in your patterns recently that may be worth a look. Open your dashboard when you have a moment." The notification (or the dashboard view it opens) **must disclose** that the caregiver was notified — "we've also shared this with [name], as you agreed." Dropping the email channel for the user is fine; dropping the *disclosure* would reintroduce the caregiver/user asymmetry we rejected.

## 7a. Alert content & tone (AGREED)

The Tier 2 email is the product's *entire output* — everything else exists to earn the right to send one message. It must be alarming enough to prompt action, never diagnostic. Skeleton:

> *Subject: An update about [Name]'s steadiness patterns*
>
> "Over the past [6 weeks], several of [Name]'s computer-use patterns — typing rhythm, mouse steadiness, and writing flow — have shown a sustained change from their personal baseline. This is **not a diagnosis**; things like stress, medication, or illness can cause similar changes. Because the change has persisted across multiple signals, we think it's worth a gentle conversation, and possibly a routine check-up. [View the dashboard]"

Required properties: plain-language signal names; states the duration; the confound disclaimer lives **in the alert itself**, not a FAQ; prescribes a *conversation* — not a doctor, not a disease. **Never** use the words decline, dementia, cognitive, or impairment in any email or notification.

**Email presentation (AGREED direction; detailed visual design deferred):** author templates in **MJML** (or React Email), compiled to HTML at build time; FastAPI fills placeholders (Jinja2) and sends via the transactional provider — never hand-write email HTML. Calm wellness palette (warm off-white, one muted accent such as sage/teal — **never red or amber, even at Tier 2**; a red banner would undo the non-alarming copy), generous whitespace, short body, one CTA button ("View the dashboard"). **Keep data out of the email** — charts in email are fragile across clients and put trend data into inboxes, a worse privacy posture than keeping it behind the dashboard link; at most one server-rendered sparkline PNG in the digest. Two template variants: weekly digest, Tier 2 alert. The email's job is to earn a click; the dashboard's job is to inform.

---

## 8. Architecture (three layers) — terminology clarified (AGREED)

A naming clarification first, because "backend" is overloaded: there are **two different "backends"** here, on two different machines.

**(1) Local desktop app — Electron (AGREED).** An Electron app has a **renderer process** (the UI — HTML/CSS/JS) and a **main process** (Node.js, with OS access). When we say "Electron's backend is JavaScript," we mean this **main process** — the *local, on-device* logic: global keystroke/mouse capture → edge feature extraction → on-device NLP → running the local embedder. **All raw events and content stay here and never leave.** Heavy work (embeddings) is batched at idle (see §14).
- **Why Electron over Tauri:** no Rust experience on the team → Electron is JS end-to-end (path of least resistance). Global input hooks (`uiohook-napi` / `node-global-key-listener`) and local-model loading (`node-llama-cpp`, which runs GGUF directly in Electron) are exactly the native work that would force us into Rust under Tauri. Tauri is a legitimate *productionise-later* option (far smaller bundle / lower memory) if someone picks up Rust — logged as roadmap, not MVP.

**(2) Remote server — Python / FastAPI (AGREED).** A *separate program on a different machine* (cloud). This is the "Python backend" — **not** the Electron main process; they're different processes on different machines talking over HTTPS. Its three jobs:
1. **Caregiver notifications** — a remote family member can't be emailed from a local-only app. Needs a DB (caregiver contact, user↔caregiver mapping, alert state/history, de-dup) + a transactional email service.
2. **Remote family dashboard** — the adult child is on another device; aggregates must be reachable.
3. **Future data value** — accumulating anonymous features over time is the only path to eventual validation/improvement.
- **Stack:** FastAPI + a DB + transactional email (Resend / Postmark / SES). Python is a plus because any server-side stats/embedding work later has numpy/scipy/scikit-learn/sentence-transformers on hand.
- **What leaves the device:** only the anonymous numeric feature vector + alert events. **Never** raw content/events.
- **Database (AGREED — local-first Postgres):** develop against **plain Postgres in Docker**, accessed via SQLAlchemy from FastAPI — instant resets (`docker compose down -v` + reseed), per-developer isolation, offline dev, no shared-DB collisions, no remote latency on every iteration, no pooler quirks (Supabase's pgbouncer transaction-mode gotchas with SQLAlchemy). The invariant that matters: **clients talk only to FastAPI; only FastAPI talks to Postgres.** For the deployed demo, swap `DATABASE_URL` to a hosted Postgres (Supabase-as-dumb-Postgres or Neon) at the deployment milestone (M6, §16) — because everything goes through SQLAlchemy this is a config change, not a migration. We use none of Supabase's other products (client-side auth, RLS, realtime, storage).

**(3) Dashboard / UI.** **One dashboard, two audiences (AGREED):** the caregiver sees the **exact same view** as the user — identical data, cosmetic differences only (third-person copy for the caregiver, e.g. "Mum's typing rhythm has been steady"; alert-delivery status). Never more detail for the caregiver than for the user. The weekly digest email is unconditional (§11); Tier 1 adds its soft line to it (§7). **UI presentation note (AGREED):** the schema in §10 is the *internal* representation; raw features (flight-time IQR, propositional density, Mahalanobis distance) are technical and must be surfaced to users as **plain-language framings** — e.g. "typing rhythm," "writing clarity," "mouse steadiness," and one overall "steadiness" trend — never raw statistics.

*Everything-on-device is only viable for pure self-monitoring with no remote caregiver — which kills a core differentiator. So we need the server.*

---

## 9. The "no ground truth" problem & how we handle it (AGREED framing)

We have **no labelled dataset** of users who did/didn't decline, and won't get one in a hackathon. Therefore:

- **There is no supervised "final model" to train.** Reframe as **unsupervised per-person anomaly/drift detection.**
- **Fusion without labels — all three documented; (a)+(c) are the MVP default:**

  **(a) Weighted z-score composite via Mahalanobis distance — MVP default.** Per feature, compute a personal z-score: z = (today − person's baseline mean) / person's baseline SD — per-person and unitless, so features on different scales become comparable. Naively summing weighted z's (weights from **literature effect sizes**, not learned) double-counts, because features are correlated (slow typing and long pauses co-move). **Mahalanobis distance** fixes this: D² = (x−μ)ᵀ Σ⁻¹ (x−μ), where Σ is the covariance from the person's stable baseline. It measures how far today's whole feature-vector is from the baseline centroid *in units that account for how features normally co-vary* — an unusual *combination* counts more than an expected one. Fully unsupervised; most explainable to judges.

  **(b) One-class / "normal-only" models** (isolation forest, one-class SVM, autoencoder reconstruction error). Learn what "normal" looks like from stable-baseline data alone, then score anomaly — no decline labels needed. Isolation forest isolates anomalies in fewer random splits; one-class SVM draws a boundary around normal; an autoencoder reconstructs normal well and abnormal poorly (error = anomaly, overkill for limited data). More flexible than Mahalanobis (non-linear / non-Gaussian normal regions) but more black-box, more data-hungry, harder to explain. Mahalanobis is essentially the linear-Gaussian special case. Optional flavour; isolation forest is the cheap add-on.

  **(c) Statistical process control — CUSUM / EWMA per feature — MVP default alongside (a).** Classic quality-control tools built to catch *small sustained shifts* (slow drift, not spikes). **CUSUM** accumulates deviations from baseline; small persistent deviations add up and cross a threshold while noise cancels — so it inherently rewards *persistence* (exactly the tier logic in §7). **EWMA** is a recency-weighted smoothed average alarmed on control limits — more responsive/tunable. Pure stats, no training.

  **How they combine (AGREED for MVP):** use **(a) Mahalanobis** for the single "overall deviation" score on the dashboard, and **(c) CUSUM** (per feature and/or on the composite) to enforce sustained-drift detection and drive the tiers. This resolves the fuse-then-detect vs detect-then-fuse question by doing **both**: Mahalanobis is fuse-then-detect (one composite you monitor); a "K-of-N features individually alarming on CUSUM" rule is detect-then-fuse — literally the multi-signal-confirmation gate. The three tier inputs become **Mahalanobis magnitude + CUSUM persistence + count of features drifting.** (b) is optional if time allows.

- **Where real data/labels could come later:** public datasets (e.g. **DementiaBank** for language), a clinical pilot/partnership, or **our own accumulated aggregates + self-reported outcomes** over time (the strategic server value).
- **Validation story for judges:** "The individual signals are literature-validated [§5]; we detect deviation in them per person. We are unsupervised drift detection, not a trained diagnostic. Clinical validation is future work." Getting this crisp matters more than any single feature.

---

## 10. Feature / data schema (AGREED — Windows-first, privacy-first)

Grounded in the papers in §5 (Vizer/Sears, Seelye, Yamada, Stringer, Kaye). Windows-first: one global-hook implementation, no multi-OS webview quirks.

### Raw events (on-device only, ephemeral)
- **Keyboard** — key-down / key-up with timestamps. For *timing* features the character isn't needed; for *linguistic* features the text is needed but is processed on-device and immediately discarded (ethically loaded path — exclude password fields, §11).
- **Mouse** — move (x, y, t), click, scroll, via global hook.
- **Context / idle** — coarse foreground-window *category*, idle start/end (`GetLastInputInfo`).
- *Windows plumbing:* low-level hooks `WH_KEYBOARD_LL` / `WH_MOUSE_LL`, wrapped for Electron by native modules like `uiohook-napi`.

### Session definition
A **session** = a bout of activity bounded by idle gaps over a **timeout (5 min)**. So **a day normally contains multiple sessions** (e.g. morning email, afternoon work, evening browsing = 3 sessions).

**Why the definition matters downstream:**
- In-session dynamics (flight time, hold time, mouse dynamics) are only coherent *within* a session (same sitting/context); across a gap, context resets. So features are computed **per session, then rolled up per day** into the daily feature vector that drift detection actually consumes.
- The timeout is literally the line between **"a pause I measure"** (a 30-second think-pause *inside* a session = a cognitively meaningful feature) and **"absence I ignore"** (a 20-minute gap *between* sessions = just not using the computer). This is how §6.2 "absence cannot masquerade as decline" gets enforced in code.
- Timeout too short (30s) → natural work fragments into noisy tiny sessions; too long (1hr) → distinct sittings merge and real gaps get absorbed. 5 min is the sensible middle.
- (Min-volume filtering of thin sessions would live here — descoped for MVP per §6.4; synthetic data generates clean sessions.)

### Aggregate features (numeric; these are what may leave the device)
Computed per session, rolled up to a daily vector.

- **Keystroke** — median + IQR hold/dwell time; **median + variability of flight time** (most cognitively informative; flight time beat hold time for MCI); typing speed; backspace/delete rate; pause rate (pauses > threshold per 100 keys).
- **Wedge features (timing × content — our differentiation, §4.5)** — pause duration *before* low-frequency/content words; backspace-burst rate *around word retrieval*. A pure-timing competitor structurally can't see these. **Build priority updated (AGREED): stretch (M6, §16)** — they are the differentiation *story*, but also the only feature requiring on-device text buffering (the ethically loaded path), and the demo narrative works fully without them; they must never block the pipeline. Pitch as designed-and-specced even if unbuilt.
- **Linguistic (on-device, text discarded)** — propositional/idea density; type-token ratio / MATTR; POS ratios (pronoun↑, noun↓); mean sentence length / syntactic-complexity proxy; filler/indefinite-word rate; self-correction rate; **semantic coherence (embedding-based — optional, the only feature needing a model; §5a, §14)**.
- **Mouse** — mean movement speed + variability; path efficiency (straight-line/actual); pause count/duration; click rate; movement count (counted as discrete movement *episodes* bounded by pauses — matching Seelye's gesture-level "number of moves" — not raw hardware samples, so a single sweep is one move regardless of length or sampling rate) (Seelye: fewer, more variable, less efficient in MCI).
- **Session / usage (low weight, confound-prone — Kaye)** — active minutes; session count; session-length distribution; time-of-day routine descriptor; day-to-day variability.

### What leaves the device
Per-day numeric feature vector + per-person baseline stats + alert events. **Never** raw events or text.

### UI presentation note
The above is the *internal* schema. In the frontend these must be surfaced as **plain-language framings** ("typing rhythm," "writing clarity," "mouse steadiness," an overall "steadiness" trend), never as raw statistics. A small **per-session stats window** (live keystroke count, current median flight time, etc.) is also planned for the demo to make live logging tangible.

---

## 11. Privacy, consent & ethics (AGREED)

- **Content never leaves the device**; only anonymous aggregate features do. Marketing line shifts from "we never look at what you type" to "your text is analysed only on your own device and never leaves it — we only ever see anonymous scores." This goes in the consent flow.
- Data governance detail (encryption, retention, who-sees-what): `docs/DATA_GOVERNANCE.md` is the source of truth.

### Caregiver visibility model (AGREED)

The caregiver sees the **exact same dashboard** as the monitored person — identical data, always available, cosmetic differences only (third-person copy; alert-delivery status). A caregiver view with *more* detail than the user's own is explicitly ruled out. Consequence: **continuous visibility is part of what the user consents to**, not just "alerts at Tier 2" — the consent flow must say "your chosen family member can view your trends anytime." The tiers gate the *push* (emails/notifications), never the *pull* (dashboard) — §7. The pitch line: "your family member sees exactly what you see, nothing more."

### Consent & setup flow (AGREED — two-sided handshake)

1. **Install happens on the monitored person's machine**, and the first-run screen is addressed to *them*, in plain language: what's captured (rhythm, not content), what leaves the device (numbers only), and who will see it — including the "anytime" dashboard access. **Capture does not start until they consent.**
2. **Caregiver linking is invite-based from the user's app:** the user (or the adult child sitting with them — the realistic setup story) enters the caregiver's email; the caregiver receives a link to the read-only dashboard. The user's dashboard permanently shows **who has access**, with a remove button.
3. **Hackathon scope:** one polished onboarding screen + a caregiver-email field; pseudonymous device ID + magic-link caregiver URL — no real account auth.

### Visibility stance (AGREED — "silent on the machine, never secret to the person")

- **No tray icon, no persistent on-screen presence.** A deliberate design choice, not a technical limitation (Electron runs headless trivially). A permanent "you are being monitored for cognitive decline" indicator is a daily stigma reminder and risks an observer effect — self-conscious typing contaminates the baseline. Invisibility-in-the-moment protects both dignity and data quality.
- **The unconditional weekly digest email is the anti-covert mechanism.** Every week, even when all is well: "Your week looked steady. Reminder: [name] can view your dashboard. Manage access here." Monitoring can never stay secret for more than a week — and, critically for this demographic, the digest **re-affirms decaying consent on a schedule**: the target population is precisely the people whose memory of having consented may fade.
- Net stance: *covert install is blocked by the consent gate; covert operation is blocked by the digest.*

---

## 12. Confounders & limitations (AGREED: acknowledge, don't solve all)

We cannot handle every confounder; we acknowledge them as limitations and handle the big ones via personal baseline + persistence.

- **Travel / holidays / illness** — handled by in-session backbone + change-point/recovery logic.
- **Device migration to phone/tablet** — hardest; **out of scope**. Frame product as "how you use *this* device when you use it." Lean on in-session dynamics (immune to migration).
- **Input-device change** (new laptop/keyboard/mouse) — resets keystroke/mouse dynamics and would read as false drift; **out of scope**, acknowledged as a limitation.
- **Missing / low-usage data handling** — plumbing (min-volume threshold, thin-day filtering, missingness side-channel) **descoped for the hackathon**; synthetic data is generated clean. Acknowledged as future work (§6.4).
- **Acute factors** — fatigue, alcohol, medication, wrist/hand injury, vision/glasses, circadian/time-of-day. Mitigated by personal baseline + persistence filtering; otherwise acknowledged.
- **Multilingualism / code-switching** — **explicitly out of scope**; assume **English input** as a stated limitation.
- **Pre-enrollment decline** — undetectable by design (we only see change from install).
- **No clinical ground truth** — see §9.

---

## 13. Scope: MVP vs vision (OPEN → largely resolved)

We cannot build real passive capture + a trained model + validation in the time. Decide explicitly what is **real** vs **simulated** in the demo — judges respect "this part is mocked, here's why" over a fragile all-live demo.

**Proposed realistic MVP:**
- A working **capture prototype** (proves it's real / not vaporware).
- A **simulated longitudinal dataset** (stable 8-week baseline).
- The **drift-detection layer** running on it (§9).
- The **dashboard** with the classic demo: **inject drift at week 9, watch it flag** across the alert tiers.

**Demo script (refined):**
1. Open the dashboard on synthetic data, **month-by-month**, showing a flat/stable ~8-week baseline.
2. **Live typing → refresh → it's logged.** The "it's real, not vaporware" proof. Show live feature values / a per-session stats window updating — but *not content* (reinforces privacy).
3. **Two-track discrimination (strongest beat):** inject a temporary "holiday" dip that does *not* alarm (recovers), then a sustained drift that *does* — visibly proving "we don't cry wolf on your vacation."
4. **Trigger the escalation:** a "simulate week-9 drift" button swaps in the drifted synthetic data and re-runs detection live → watch it climb the tiers → Tier 2 fires → **email arrives in a real inbox shown on screen.** Frame honestly to judges: "detection runs on the longitudinal data; here we fast-forward to the flagged state." Keep live inference off the critical path.

**Key scope decisions — now resolved:**

- **Demo data pipeline — one pipeline, one user (AGREED).** Seed the DB with ~12 weeks of synthetic daily vectors for demo-user-1 **through the real ingestion path**; the Electron app runs under the same user ID, so live typing during the demo becomes today's (partial) daily vector via the real `POST /v1/ingest/daily-features`. The dashboard shows the synthetic history with today's live point appended. The drift/holiday buttons swap or append synthetic days for the same user and re-run detection. Judge-facing line: "everything after capture is one real pipeline; only the *history* is synthetic, because we can't wait 12 weeks."
- **Embedded/local model — classic NLP for MVP; small *embedder* optional (AGREED).** All linguistic features are classic NLP (spaCy/NLTK) except semantic coherence, which needs a small off-the-shelf embedder (tens–hundreds of MB, CPU, ms-scale). Coherence is the marginal feature; include if time. **No generative LLM required.**
- **Delivery vehicle — Electron desktop app (AGREED).** Required for local model + global hooks; an extension can't. (See §8.)
- **Fine-tuning — OUT for MVP (AGREED).** See §14.

---

## 14. Local-model reference (embedder-only for MVP)

- **Desktop app, not extension** — an extension can't load/run a model; a native app (Electron) can bundle llama.cpp / ONNX Runtime.
- **The only local model in the MVP is a small *embedder*** (for semantic coherence, §5a) — tens–hundreds of MB, CPU, ms-scale. Not a generative LLM.
- **Don't run inference continuously** — batch it at **idle + plugged-in + low-load**, like OS backup/indexing. Continuous inference would spin fans / drain battery and break the "passive, unnoticed" promise. (For the demo, run on demand.)
- **Realistic model ceiling** (if a generative model is ever added) for ordinary consumer laptops (8–16GB RAM, often no GPU): **1–3B, 4-bit quantized** — Llama 3.2 1B/3B, Gemma small, Phi-3.5 Mini, Qwen2.5 1.5B/3B. 1B @ Q4 ≈ 1–2GB RAM, CPU-runnable; 3B on CPU ≈ a few tok/s (fine for idle batches, not real-time). Runtime: **llama.cpp / GGUF.**
- **Local-model integration (Electron):** either `node-llama-cpp` (runs GGUF directly in the Electron main process, zero-config, works in Node/Electron) or run **Ollama / `llama-server` as a sidecar** child process with an OpenAI-compatible localhost endpoint. Both keep everything on-device.
- **Fine-tune vs off-the-shelf (RESOLVED: no fine-tuning for MVP).** The system is *unsupervised drift detection* (§9) — there are **no decline labels to fine-tune toward**, so a model here would only ever be a *feature extractor*, never a "decline detector." For MVP: off-the-shelf classic NLP + an off-the-shelf small embedder for coherence; no fine-tuning (more reliable, explainable, and defensible than a fine-tuned black box). The *only* legitimate future fine-tuning use case is **feature-extraction distillation** — training a small local model, **once, centrally**, on generic text annotated with a linguistic feature (labels from a bigger model or a parser), to output that score reliably where a tiny model does poorly by prompt alone — then shipping it quantized. **Never per-user, never on user content.** Roadmap footnote, not MVP.

---

## 14a. Synthetic data & evaluation harness (AGREED)

The synthetic-data generator is **one component with three jobs**: demo data (§13), threshold tuning, and evaluation. With no clinical ground truth, the harness *is* the middle layer of the validation story: **literature validates the signals (§5); synthetic evaluation validates the detector; clinical validation is future work.** Say it in exactly those layers.

### What synthetic evaluation CAN and CANNOT establish

**Can test:**

- **Pipeline correctness** — CUSUM accumulates, tiers transition, hysteresis/dedup/cooldown behave as specified.
- **Threshold sanity** — a quantified false-positive rate under realistic noise (CUSUM thresholds and tier gates are otherwise hand-waved; the harness is how they get set honestly).
- **Discrimination** — drift-shaped patterns escalate while confound-shaped patterns (dip-and-recover) do not. This is *not* circular: the recovery logic must **distinguish two pattern classes**, not merely detect one.

**Cannot test:**

- Whether real cognitive decline actually looks like the generator's output. No synthetic setup fixes this; state it plainly to judges rather than let them discover it.

### Generator rules (anti-leakage)

The trap: if the generator says "drift = shift feature means by 1σ" and the detector says "drift = feature means shifted by 1σ," the evaluation proves arithmetic, not the product. Two rules prevent this:

1. **Never tune and report on the same data.** Tune thresholds on one set of RNG seeds; report metrics on freshly generated users. Slide line: "we tuned thresholds on one synthetic cohort and report metrics on a fresh one." One line of code; cheap rigor judges notice.
2. **Write the generator "world-first," not "detector-first."** The detector assumes roughly Gaussian features, independence across days, clean linear drift — so the generator must deliberately violate all of that the way reality would: per-user heterogeneity (each simulated user gets their own baseline means/variances), weekday/weekend structure, autocorrelated noise (tired weeks), occasional outlier days, correlated features (slow typing co-moves with more pauses), drift as a **noisy irregular ramp** rather than a clean slope, and confounds (holiday = step-down-then-recover) generated by their own rules that **never reference detection thresholds**. If the detector survives a generator messier than its own model, the evaluation means something.

### Cohorts & targets

| Cohort | Size | Contents | Target |
|---|---|---|---|
| Stable | ~300 users × 6 months | No drift; realistic noise + routine structure | **Zero Tier 2 observed; Wilson 95% upper bound < 3%** (headline specificity number); Tier 1 touched in <~5% of user-weeks |
| Drift | ~100 users | Sustained multi-signal ramp to ~1–1.5σ over 6–8 weeks (modelled on §5 effect sizes), known onset | **Tier 2 within 4–6 weeks of onset** (time-to-detection); sweep ramp size → minimum-detectable-drift curve |
| Confound | ~100 users | Holiday dips, illness weeks, step-change-then-recover | **Zero Tier 2 observed; Wilson 95% upper bound < 6%** — the quantified "we don't cry wolf on your vacation" |

Compute cost is a non-issue: 300 users × 180 days ≈ 54k rows of ~20 numbers; generate + detect + score runs in seconds on a laptop. Cohort sizes are chosen for statistical meaning, not budget — the real effort is generator realism, which is fixed work regardless of how many users are sampled from it. (Sizes grew from 100/50/50 at M3 Checkpoint 1, 2026-07-07: at n=100 even a perfect 0-false-alarm run has a Wilson upper bound of 3.7%, so the zero-Tier-2 targets were unfalsifiable; all rate metrics now report Wilson 95% CIs.)

**M3 Checkpoint 1 note (2026-07-07):** an oracle detectability bound (whitened CUSUM on the generator's true hidden state; `tasks/oracle-bound-findings.md`) showed the original single-latent world made these targets infeasible for *any* detector at spec drift magnitude — best-possible was 16% within 56d against the 80% target, because drift was injected into the same sticky common-mode channel as tired-week noise. Decision: targets stand; the world is recalibrated through the multi-latent factor-model restructure (drift loads on motor+linguistic domain states, illness stays common-mode — domain-structured decline per §5 literature). The oracle ceiling is re-measured on the restructured world before any retuning; targets are restated only if still infeasible.

**M3 Checkpoint 2 note (2026-07-07):** on the restructured world (3-latent factor model, 24 metrics incl. a 6-metric writing-clarity group, motor-excursion confound) the re-measured ceiling clears the targets: an ideal per-domain detector requiring BOTH motor and linguistic evidence detects 89% within 56d (Wilson 95% CI 81.4–93.7) at spec 1.5σ with stable false alarms 3/300 (upper bound 2.9%). Notably the multi-signal AND-rule beats the magnitude-optimal matched filter (71%) *because* confounds are common-mode or single-domain — the world now structurally rewards the detection approach the product ships. Targets unchanged; constants frozen (`tasks/m3-checkpoint2-freeze.md`).

### M3 report-profile results (2026-07-07 — the one pre-registered run)

Shipped detector: `drift-detector-v2` (whitened innovations, group-pooled evidence with common-mode rejection via the drift-blind usage channel, regularized reference SDs, keystroke+mouse+linguistic AND gate with 3-day sustain; frozen at `tasks/m3-checkpoint3-freeze.md`). Held-out report cohort, evaluated exactly once:

| Target | Result | Verdict |
|---|---|---|
| Stable: zero Tier 2, upper bound < 3% | 2/300 (0.7%, CI 0.2–2.4%) | **Met** |
| Stable: Tier 1 in < 5% of user-weeks | 2.3% | **Met** |
| Confound: zero Tier 2, upper bound < 6% | 4/100 (4.0%, CI 1.6–9.8%) | Point ≤ 6% met; upper-bound target missed |
| Drift: Tier 2 within 4–6 weeks at ~1.5σ | 10% within 56d (CI 5.5–17.4); median 55d | **Missed** |

The specificity story holds; the sensitivity target does not, and the reason is measured rather than mysterious: the oracle ceiling is 89%, v2 demonstrates oracle-level detection power at loose thresholds, and the gap is the cost of estimating per-user whitening/rejection/reference parameters from a 42-day baseline while honoring the false-alarm budget. v2 beats the naive z-score stub on identical held-out users at Fisher p ≈ 1e-10 (ever detected: 39% vs 3%) and p ≈ 0.0097 (within 56d) — the multi-signal, domain-aware design is doing real, statistically significant work; the personal-baseline estimation window is the binding constraint. Owner decisions queued in `tasks/m3-report-run-writeup.md`: restate the sensitivity target vs pursue longer/rolling baselines (M4+), and fix the arithmetically-unfalsifiable confound bound (< 6% at n=100 requires ≤ 1 event).

These rules and the can/cannot boundary must also land in `docs/TESTING.md` and a synthetic-data spec when M2 (§16) is built.

---

## 15. Open items checklist

- [x] **Scope decision:** embedded local model — resolved: classic NLP for MVP; small embedder optional for coherence (§13, §14).
- [x] **Scope decision:** real vs simulated — resolved: capture prototype real; longitudinal dataset simulated; drift injected for demo (§13).
- [x] Feature & data schema — resolved (§10).
- [x] Drift/baseline algorithm — resolved: Mahalanobis composite + per-feature CUSUM, doing both fuse-then-detect and detect-then-fuse (§9).
- [x] Delivery vehicle — resolved: Electron desktop app, Windows-first (§8).
- [x] Backend stack — resolved: Electron main process (local, JS) + Python/FastAPI server (remote); email service TBD among Resend/Postmark/SES (§8).
- [x] Fine-tuning — resolved: out for MVP (§14).
- [x] **Database** — resolved: local Docker Postgres now; hosted Postgres (Supabase-as-dumb-Postgres / Neon) via `DATABASE_URL` swap at deployment (§8).
- [x] Consent & covert-monitoring stance — resolved: two-sided handshake; no tray icon + unconditional weekly digest as the anti-covert mechanism (§11).
- [x] Caregiver visibility — resolved: same dashboard for user and caregiver; tiers gate push, not pull (§7, §11).
- [x] Baseline window — resolved: 21 usable days (min 14), frozen for MVP, guarded slow adaptation as roadmap, calibrating UI state (§6).
- [x] Alert channels, content & email tone — resolved (§7, §7a). Detailed visual design of emails/dashboard deferred to build time.
- [x] Success metrics — resolved: three-cohort evaluation harness with targets, tune/report seed split, generator anti-leakage rules (§14a).
- [ ] Deeper confounder handling (§12).
- [ ] Email/dashboard visual design execution (template look, palette, layout) — deferred, direction agreed in §7a.

## Settled decisions log

- Non-diagnostic, consumer, early-signal positioning — **settled**.
- Multi-signal fusion as robustness story — **settled**.
- Caregiver loop (email-in, alerts-out + on-screen), confidence-gated — **settled**.
- Personal-baseline-only, deviation-not-absolute — **settled**.
- In-session dynamics as backbone; session frequency low-weight — **settled**.
- Missing-data handling **descoped for the hackathon** → limitation/future work; synthetic data generated clean (§6.4) — **settled**.
- Change-point/recovery logic; only sustained non-recovering drift counts — **settled**.
- Model the shape of the routine, not the count — **settled**.
- Unsupervised anomaly detection, no supervised final model; simulated data for demo — **settled**.
- Fusion: all three methods documented; **MVP = Mahalanobis composite + per-feature CUSUM tiers**; both fuse-then-detect and detect-then-fuse (§9) — **settled**.
- Alert tiers with Tier 0 as an internal accumulator state (may show as a quiet self-view trend, no family alert) (§7) — **settled**.
- Feature/data schema defined, Windows-first, privacy-first; UI surfaces plain-language framings (§10) — **settled**.
- Session = 5-min idle-timeout; per-session features rolled up to a daily vector (§10) — **settled**.
- Semantic coherence = the only model-dependent feature; small off-the-shelf embedder, optional/time-permitting (§5a) — **settled**.
- **Delivery = Electron desktop app** (JS renderer + main process); Tauri = productionise-later roadmap (§8) — **settled**.
- **Remote server = Python / FastAPI**; database Supabase-leaning (final call open) (§8) — **settled** (stack).
- **Fine-tuning out for MVP**; only future use = central feature-extraction distillation (§14) — **settled**.
- Backend required (notifications + dashboard + future data) — **settled**.
- English-only assumption; multilingualism out of scope — **settled**.
- Device migration out of scope — **settled**.
- **Gamification removed** — **settled**.
- **Caregiver sees the same dashboard as the user**; tiers gate the push (notifications), never the pull (dashboard) (§7, §11) — **settled**.
- **Consent = two-sided handshake** (first-run consent on the user's machine gates capture; invite-based caregiver magic link; visible access list with revoke) (§11) — **settled**.
- **No tray icon; unconditional weekly digest email as the anti-covert / consent-re-affirmation mechanism** ("silent on the machine, never secret to the person") (§11) — **settled**.
- **Baseline = 21 usable days (min 14), frozen for MVP**; guarded slow adaptation = roadmap; "learning your rhythm" calibrating state (§6) — **settled**.
- **Tier 2 channels:** styled email to caregiver + gentle desktop notification to user, with disclosure that the caregiver was notified; Tier 1 = soft line in the digest (§7, §7a) — **settled**.
- **Alert copy rules:** confound disclaimer inside the alert; prescribes a conversation; never "decline/dementia/cognitive/impairment"; MJML templates, calm palette, no data in emails (§7a) — **settled**.
- **Demo = one pipeline, one synthetic user**; live capture appends as "today" through the real ingestion path (§13) — **settled**.
- **Evaluation = three-cohort synthetic harness** (stable/drift/confound) with tune-vs-report seed split and world-first generator rules (§14a) — **settled**.
- **Database = local Docker Postgres now, hosted Postgres at deploy**; clients talk only to FastAPI (§8) — **settled**.
- **Wedge features re-prioritised to stretch (M6)** — differentiation story, but never blocks the pipeline (§10, §16) — **settled**.
- **Milestones M1–M6 defined** (§16) — **settled**.

---

## 16. Milestones (AGREED)

Feature-level, not implementation-level. Ordered so each milestone is independently demo-able and the riskiest integrations land first. Two deliberate ordering choices: **M2 before M3** (the detector can't be tuned or sanity-checked without the synthetic world, and building the generator second-guesses you into detector-first, leaky generation), and **wedge features in stretch** (see §10).

### M1 — Walking skeleton (riskiest integration first)

One thin vertical slice through the entire architecture, minimal features.

- Electron app with global keyboard/mouse hooks capturing **timing only** (no text yet)
- Session segmentation (5-min idle timeout); starter features: flight-time median/IQR, typing speed, backspace rate, mouse speed/pause counts
- Daily rollup → `POST /v1/ingest/daily-features` → Postgres (local Docker)
- Bare dashboard page showing "today's numbers arrived"
- Live per-session stats window (keystroke count, current flight-time median) — the "it's real" demo beat, cheap to build now

**Done when:** typing on the real machine produces a real feature vector in the database, visible on a page. *De-risks the two scariest unknowns (global hooks in Electron; end-to-end pipeline) in week one.*

### M2 — Synthetic world (generator + evaluation harness)

The component that is simultaneously demo data, tuning data, and evaluation (§14a).

- World-first generator: per-user heterogeneity, weekday/weekend structure, autocorrelated noise, correlated features, outlier days
- Drift injection (noisy ramps, configurable magnitude/onset); confound injection (holiday step-dip-recover, illness weeks)
- Seed script populating the DB with demo-user history **through the real ingestion path**
- Evaluation harness: three cohorts, reporting FP rate / time-to-detection / minimum-detectable-drift; tune-vs-report seed split
- Documentation: generator rules + can/cannot-test boundary into `docs/TESTING.md` and a synthetic-data spec

**Done when:** one command generates cohorts and prints the three metrics for a stub detector.

### M3 — Detection engine

The scientific core, tuned honestly against M2.

- 21-usable-day frozen baseline (mean, SD, covariance) per user
- Per-feature z-scores + Mahalanobis composite; per-feature CUSUM
- Change-point/recovery logic (recovered dips retroactively excluded)
- Tier state machine (0/1/2) with hysteresis, dedup, cooldown
- Thresholds set via the harness; metrics slide produced from a fresh cohort

**Done when:** the harness shows Tier 2 firing on drift cohorts within ~4–6 weeks of onset, and zero Tier 2 on stable and confound cohorts.

### M4 — Dashboard (one view, two audiences)

- Plain-language trend groups ("typing rhythm," "mouse steadiness," overall "steadiness") — no raw statistics
- Month-by-month trend view over synthetic history, today's live point appended
- Tier state surfaced in non-alarming copy; "calibrating" state designed (screenshot-grade is fine)
- Same view for user and caregiver; caregiver copy in third person; visible access list ("who can see this")

**Done when:** the full demo story is *visible*: flat baseline → holiday dip (no alarm) → sustained drift (tiers climb).

### M5 — Caregiver loop, consent, and alerts

- First-run consent screen addressed to the user (what's captured, what leaves, who sees)
- Caregiver invite by email → magic-link read-only dashboard access; user can revoke
- Weekly digest email (MJML template, calm palette) — unconditional, the anti-covert mechanism; Tier 1 adds its soft line
- Tier 2: styled email to caregiver + gentle desktop notification to user (with "we've also shared this with [name]" disclosure)

**Done when:** injecting drift end-to-end produces a real styled email in a real inbox and a desktop notification on the machine.

### M6 — Demo assembly, deployment, and stretch features

- `POST /v1/demo/inject-drift` and `/v1/demo/inject-holiday-dip` wired to demo buttons; demo-mode gating verified
- Deploy: FastAPI on a small host + hosted Postgres (Supabase-as-dumb-Postgres or Neon; `DATABASE_URL` swap); email domain verified
- Rehearse the four-beat demo script (§13); screenshots/slides for calibrating state and harness metrics
- **Stretch, in priority order:** (1) wedge features (pause-before-content-words, backspace bursts — needs on-device text buffering with password-field exclusion), (2) classic-NLP linguistic features, (3) embedding-based semantic coherence

**Done when:** the demo runs on the deployed stack twice in a row without intervention.
