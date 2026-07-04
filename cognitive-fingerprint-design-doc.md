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
| 1 | Keystroke + linguistic | Vizer & Sears (2011/2015) — https://link.springer.com/chapter/10.1007/978-3-642-25364-5_34 | Combined keystroke+linguistic reached **AUC 0.80** for pre-MCI | The 0.80 **relied on linguistic content**; keystroke-timing alone ≈77%. Tiny sample (~11 MCI / 12 HC). Later work found keystroke+linguistic didn't beat keystroke alone. |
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
   - Consequence: a **baseline-establishment window** (weeks) is required before detection can begin.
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

**On Tier 0 (why it's a tier at all):** Tier 0 is a *state*, not an *action* — "we detect a faint signal but choose not to surface it." It earns its place for two reasons: (1) it's the **accumulator** — a Tier-0 signal that *persists* across weeks is exactly what escalates to Tier 1/2 via persistence filtering, so it must be represented internally even though nothing is sent; (2) it documents the sensitive end of the design (we catch weak/early signals; we just don't act yet). **Display decision (AGREED, leaning):** by default Tier 0 shows *no alert* and sends *nothing* to family; on the user's own self-view we *may* reflect it as a quiet trend line (the raw steadiness score moving) with no alarming language — which is also what makes the demo legible, since it's the visible "system is watching" runway before any alarm fires.

**Principle for the pitch:** the acceptable error tradeoff is set by *what the alert makes someone do*. Our positive outcome is "consider a check-up" — low-harm, reversible — so we lean sensitive at low tiers and reserve strict specificity for the tier that actually worries a family. Bias overall toward avoiding false alarms in the family context (a false "your mum may be declining" erodes trust fast) — but never at the cost of silently missing true, sustained, multi-signal decline.

**Other tier inputs we can consider (OPEN):** deviation magnitude (σ / Mahalanobis distance), trend monotonicity/consistency, count of features drifting, a continuous concern score mapped to tier ranges (instead of hard cutoffs), hysteresis (a higher bar to *enter* a tier than to *leave* it, to stop flickering), and cool-down/dedup on Tier 2.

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
- **Database (OPEN — leaning Supabase for the hackathon):** Supabase (managed Postgres) wins on dev velocity and team collaboration; AWS (RDS / DynamoDB / Aurora) is more scalable but heavier setup (IAM, etc.) and slower for a team mid-hackathon. Both migratable later (Supabase→RDS is Postgres→Postgres). Recommendation: Supabase now, AWS as a productionise option. Final call deferred.

**(3) Dashboard / UI.** Non-alarming weekly digest (tone OPEN — §13). **UI presentation note (AGREED):** the schema in §10 is the *internal* representation; raw features (flight-time IQR, propositional density, Mahalanobis distance) are technical and must be surfaced to users as **plain-language framings** — e.g. "typing rhythm," "writing clarity," "mouse steadiness," and one overall "steadiness" trend — never raw statistics.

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
- **Wedge features (timing × content — our differentiation, §4.5)** — pause duration *before* low-frequency/content words; backspace-burst rate *around word retrieval*. A pure-timing competitor structurally can't see these; prioritise.
- **Linguistic (on-device, text discarded)** — propositional/idea density; type-token ratio / MATTR; POS ratios (pronoun↑, noun↓); mean sentence length / syntactic-complexity proxy; filler/indefinite-word rate; self-correction rate; **semantic coherence (embedding-based — optional, the only feature needing a model; §5a, §14)**.
- **Mouse** — mean movement speed + variability; path efficiency (actual/straight-line); pause count/duration; click rate; movement count (Seelye: fewer, more variable, less efficient in MCI).
- **Session / usage (low weight, confound-prone — Kaye)** — active minutes; session count; session-length distribution; time-of-day routine descriptor; day-to-day variability.

### What leaves the device
Per-day numeric feature vector + per-person baseline stats + alert events. **Never** raw events or text.

### UI presentation note
The above is the *internal* schema. In the frontend these must be surfaced as **plain-language framings** ("typing rhythm," "writing clarity," "mouse steadiness," an overall "steadiness" trend), never as raw statistics. A small **per-session stats window** (live keystroke count, current median flight time, etc.) is also planned for the demo to make live logging tangible.

---

## 11. Privacy, consent & ethics (OPEN — but flagged as important)

- **Content never leaves the device**; only anonymous aggregate features do. Marketing line shifts from "we never look at what you type" to "your text is analysed only on your own device and never leaves it — we only ever see anonymous scores." Put this in the consent flow.
- **The covert-monitoring problem** — an adult child silently installing this on a parent is an ethical landmine and judges will poke it. Decide our stance: does the monitored person consent? See their own data? Get told a family member receives alerts? A clean, humane consent flow is itself a differentiator.
- Data governance: encryption, retention, who-sees-what.
- *Status: acknowledged as important; detailed flow deferred.*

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

## 15. Open items checklist

- [x] **Scope decision:** embedded local model — resolved: classic NLP for MVP; small embedder optional for coherence (§13, §14).
- [x] **Scope decision:** real vs simulated — resolved: capture prototype real; longitudinal dataset simulated; drift injected for demo (§13).
- [x] Feature & data schema — resolved (§10).
- [x] Drift/baseline algorithm — resolved: Mahalanobis composite + per-feature CUSUM, doing both fuse-then-detect and detect-then-fuse (§9).
- [x] Delivery vehicle — resolved: Electron desktop app, Windows-first (§8).
- [x] Backend stack — resolved: Electron main process (local, JS) + Python/FastAPI server (remote); email service TBD among Resend/Postmark/SES (§8).
- [x] Fine-tuning — resolved: out for MVP (§14).
- [ ] **Database:** Supabase (leaning) vs AWS — final call deferred (§8).
- [ ] Consent & covert-monitoring stance; data governance (§11).
- [ ] Deeper confounder handling (§12).
- [ ] Dashboard tone / non-alarming weekly-digest UX (§8, §13).
- [ ] Success metrics: time-to-detection on simulated drift, false-positive rate on stable simulated users, minimum detectable drift magnitude (needed since no clinical ground truth).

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
