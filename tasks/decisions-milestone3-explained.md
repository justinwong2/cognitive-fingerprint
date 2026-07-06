# Milestone 3 Decisions, Explained Simply

Date: 2026-07-06
Companion to: `tasks/plan-milestone3.md` (the formal plan) and
`tasks/slices-milestone3.md` (the build order)

This document explains the eleven decisions from the M3 planning session in
plain language: what each choice is, why it's the right one, and what it
commits us to. It's written so you can read it once and explain any decision
to someone else.

First, one paragraph of context. Milestone 3 is the **detection engine** — the
part of the system that watches a person's daily numbers (typing rhythm, mouse
steadiness, usage) and decides when a sustained change from their personal
baseline is worth escalating. Milestone 2 built a synthetic world of fake users
(stable ones, declining ones, ones who just went on holiday) so the detector
can be tested and tuned honestly. M3 replaces the placeholder detector with
the real one.

---

## 1. The detector is a pure library — no database, no API yet

**The choice:** the M3 detector is plain Python code that holds everything in
memory. The only thing that runs it is the M2 test harness. Wiring it into the
real API and database waits until Milestone 4.

**Why this is right:** tuning the detector means running "generate fake users →
detect → read the scores" hundreds of times. If every run had to go through a
database, each loop would take minutes instead of seconds. Keeping the detector
pure keeps the tuning loop fast — and M4 (the dashboard) is the first thing
that actually *needs* detection results stored anywhere.

**What it entails:** the demo user seeded into the database won't have a tier
state until M4. That's fine — nothing displays it yet.

---

## 2. Keep the 21-day baseline, fix the statistics with "shrinkage"

**The problem in plain terms:** the detector needs to know not just each
person's normal values, but how their 18 metrics normally *move together*
(when their typing slows, do their pauses also lengthen?). That's 171
"relationships" estimated from only 21 days of data — like polling 21 people
and publishing 171 cross-tabulations. The numbers exist, but they're mostly
noise, and the math that uses them (Mahalanobis distance) amplifies that noise
badly.

**The choice:** keep the 21-day baseline, and apply **shrinkage**: blend the
measured relationships with a "no relationships" version, controlled by one
dial. We keep a damped version of what we observed — enough to notice unusual
*combinations*, not enough to let 21 days of noise blow up.

**Why not just use more days?** To make the raw statistics trustworthy you'd
need 3–8 *months* of baseline — during which the app detects nothing. That's a
terrible product trade ("install now, protected in half a year"), and a longer
frozen window also risks absorbing early real decline into "normal." Shrinkage
buys the statistical safety without the wait. The baseline length stays a
config knob, and we'll run one sweep (21 vs 28 vs 42 days) to confirm the
choice with numbers instead of opinion.

**One-sentence version for others:** "21 days is enough to learn someone's
averages but not the fine-grained correlations, so we deliberately damp the
correlation estimates instead of pretending we know them."

---

## 3. The alarm only watches the "getting worse" direction

**The choice:** for each of the 18 metrics, research tells us which direction
means decline (typing slower = worse, more pauses = worse, wobblier mouse
paths = worse...). We write that down in an 18-row table — each row tagged
with where the knowledge came from — and the detector only accumulates
evidence in the "worse" direction.

**Why this is right:** two reasons. All our detection power aims at the one
change we care about, and the system *structurally cannot alarm on someone
improving*. If a user gets a keyboard they love and types faster, nothing
accumulates. That's both correct and a nice thing to be able to say out loud.

**What it entails:** we're committing to a belief about each metric's decline
direction. That's why the table is a first-class, visible artifact with a
source tag per row — if a direction is genuinely uncertain, we mark it and
watch both directions for that metric only.

---

## 4. How the alarm accumulates: the leaky bucket (CUSUM)

**The idea in plain terms:** for each metric, keep a running tally. Each day,
add how far today was from the person's baseline, minus a small allowance —
so ordinary noise drains away. Only a *persistent* lean in one direction makes
the tally climb until it crosses a threshold. This is a classic
quality-control tool called CUSUM; think of it as a **leaky bucket that only
fills if the drip is steady**.

**Why this is right:** real decline is slow and persistent; noise and bad days
are transient. The bucket mechanically rewards persistence and forgives
one-offs — which is exactly the "sustained drift, not bad days" promise the
whole product makes.

---

## 5. Two tiers, and what it takes to reach each

**The choice:**

- **Tier 1** ("we're keeping an eye on it") fires when the *overall* pattern —
  a single combined score across all 18 metrics — has persistently drifted.
- **Tier 2** (the "worth a conversation" family alert) demands more: the
  overall drift **plus** at least two independent signal groups each drifting
  on their own — and at least two metrics within a group must agree before
  the group counts, so one quirky metric can never carry it.

**The subtle sub-decision:** the *usage* group (how often/long someone uses
the computer) does **not** count toward that two-group confirmation. Usage is
too easily confounded — a busy month, a new hobby, a houseguest. With usage
excluded, Tier 2 effectively requires **typing and mouse — two independent
motor skills — to independently agree**. Usage still contributes to the
overall score; it just can't be one of the two confirming witnesses.

**One-sentence version:** "A soft flag needs sustained overall drift; the
family alert needs two independent kinds of evidence to agree, and 'using the
computer less' is never allowed to be one of them."

---

## 6. Holidays and flu: the recovery-reset

**The problem:** someone has a rough two weeks — flu, stress, travel — types
worse, then returns to normal. During those weeks the buckets were legitimately
filling. If we do nothing, that leftover evidence gives a *future* real
decline a head start, or worse, triggers a false alarm.

**The choice:** if a person's scores sit back inside their normal band for 7
consecutive active days, we declare the episode recovered: **empty every
bucket, drop back to Tier 0, close the episode.** The dip is effectively
erased, as if it never happened.

**Why this is right:** it delivers the product promise — "we don't cry wolf on
your vacation" — with one simple rule instead of a second, complicated
change-detection system. And note what's handled for free: a pure holiday
(away from the computer) produces *no data at all*, so nothing accumulates in
the first place. The reset exists for the harder case: present but temporarily
degraded.

**What it entails (the honest fine print):** a dip that *never* recovers is
indistinguishable from decline — by design. If someone's "flu" lasts six
weeks, flagging it is arguably the right behavior for a worth-a-conversation
tool. Also, the reset can't prevent an alarm *during* week two of a bad flu —
that job belongs to the Tier 2 thresholds, which are tuned so that a 1–2 week
dip mathematically can't reach the family alert. The synthetic confound cohort
exists precisely to verify this.

---

## 7. Tiers are sticky, and every alert belongs to an "episode"

**The choice:** the only moves the system can make are *escalate*
(0 → 1 → 2) or *fully recover* (anything → 0 via the recovery-reset). There's
no drifting halfway back down. And whenever a user leaves Tier 0, an
**episode** opens — a named period of concern that records how serious it got
and closes only on recovery.

**Why this is right:** without stickiness, a user hovering near a threshold
would flicker Tier 1 → 0 → 1 → 0, which is confusing on a dashboard and
corrosive to trust. Sticky tiers mean the system's posture is always
explainable: "we're watchful until you're demonstrably back to your normal."
Episodes solve a different future problem: Milestone 5 must never email a
family member twice about the same thing. "One email per episode" is only
possible if episodes exist as first-class things — so M3 creates them now.

---

## 8. Tuning: few knobs, scripted sweeps, and one golden rule

**The choice:** most numbers in the detector are fixed by convention (textbook
values, structural choices we've reasoned about above). Only **four** are
genuinely tuned: the two alarm thresholds, how many days drift must sustain,
and the shrinkage dial. Tuning runs as scripted sweeps over the *tuning*
cohort of synthetic users, we pick a configuration that sits on a **plateau**
(where the neighbors perform about as well — a config that only works at one
exact setting was fitted to noise), and then—

**The golden rule:** the *report* cohort — a completely separate set of
synthetic users — is run **exactly once** against the frozen configuration,
and that single run produces every headline number. Re-running the report
until the numbers look good would quietly turn the exam into a practice test.
One config, one report run, no do-overs.

**One-sentence version:** "We practice on one set of fake users and take the
exam exactly once on a fresh set."

---

## 9. The tests check the machinery, never the tuning

**The choice (your call, and the right one):** the automated test suite
verifies that the *mechanics* work — buckets fill and drain correctly, illegal
tier jumps can never happen, recovery really erases evidence — always using
small hand-built examples with test-chosen thresholds. **No test ever asserts
that the currently tuned setup detects well.** Effectiveness numbers live only
in the harness reports, labeled with the exact configuration that produced
them.

**Why this is right:** you tune the detector yourself. If tests asserted
"detects drift in N weeks," every retune would break the test suite and you'd
be editing tests to match your tuning — which makes the tests meaningless.
Instead: tests guarantee the machine works; the harness measures how well your
current settings perform. The "did my retune break something?" check is simply
rerunning the harness.

---

## 10. One small technical choice: what counts as a "normal distance"?

**The problem:** the overall score is a *distance* — how far today's full
pattern sits from the baseline's center. But distance is always positive; even
on a perfectly normal day it's never zero. So the bucket for the overall score
needs to know: *what's a normal distance for this person?*

**The choice:** measure it empirically — after freezing the baseline, score
the 21 baseline days *themselves* and use their typical distance as this
person's "quiet-day" reference. (The alternative was a textbook formula, but
our deliberate statistical adjustments make the textbook assumptions wrong.)

**The fine print:** grading the baseline days against a baseline built *from
them* makes them look slightly flatteringly normal, so later days look
slightly more unusual than they are. This bias is small, points in the
cautious direction, and gets absorbed when the threshold is tuned anyway. It's
documented rather than hidden.

---

## 11. Housekeeping that keeps the codebase honest

Three structural choices, briefly:

- **The shared types move to the detection package.** The tier definitions and
  detector interface were parked in the synthetic package during M2; they're
  really production concepts (the dashboard and alerts will use them), so M3
  moves them home. The guard that matters stays: the fake-world generator is
  never allowed to peek at detection code, so it can't accidentally be built
  to match the detector (which would make evaluation circular).
- **The detector gets its own config file** (`detection.yaml`), separate from
  the synthetic world's config — because in M4 the real API needs these
  thresholds at runtime with no synthetic code in sight. Every knob from the
  decisions above lives there, commented, with sources.
- **The detector reports more than a tier number.** It returns *why*: which
  groups are drifting, how full each bucket is, which episode is open. The
  dashboard ("your typing rhythm has been more variable lately") and the
  alert emails will need the why, not just the verdict.

---

## The one-breath summary

Learn each person's normal for three weeks. Then, each day, measure how far
they've drifted from their own normal — only in the direction that matters —
and pour that into leaky buckets that fill only under persistent change. A
soft flag needs the overall pattern to drift; the family alert needs two
independent motor skills to agree, and reduced computer use never counts as
evidence. A dip that heals within a week erases itself completely. Once
concerned, stay concerned until recovery is demonstrated. Tune four dials on
practice data, take the exam once on fresh data, and let the tests protect the
machinery while the human owns the tuning.
