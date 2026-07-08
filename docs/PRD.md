# Product Requirements Document

Status: reverse-engineered from the current repository
Date: 2026-07-08
Product: Cognitive Fingerprint

## Source Basis

This PRD was reconstructed from the implemented code and current documentation:

- `README.md`
- `ARCHITECTURE.md`
- `docs/API.md`
- `docs/SCHEMAS.md`
- `docs/DATA_GOVERNANCE.md`
- `docs/TESTING.md`
- `docs/specs/2026-07-04-hackathon-mvp-design.md`
- `docs/specs/2026-07-05-synthetic-data.md`
- `docs/specs/2026-07-06-detection-engine.md`
- `api/app/`
- `desktop/src/`

When this document conflicts with lower-level API, schema, or data-governance docs, the lower-level contract should be updated or this PRD should be corrected in the same change.

## Product Summary

Cognitive Fingerprint is a privacy-first desktop wellness product that passively learns a person's normal computer-use patterns and flags sustained change from that person's own baseline. The app uses typing rhythm, mouse steadiness, writing-clarity features, and routine-shape context to produce a non-diagnostic early signal that may be worth a human conversation.

The product is not a medical device, diagnostic classifier, dementia detector, or cross-person risk score. It is a personal-baseline drift monitor with explicit consent, local raw-data handling, and opt-in caregiver sharing.

## Problem

Families and older adults may notice changes in routine, typing fluency, mouse control, and written expression only after those changes become obvious. Traditional assessments are episodic and clinical. A passive desktop tool can surface sustained changes earlier, but only if it avoids surveillance creep, raw-content collection, and alarming clinical claims.

## Product Goals

1. Detect sustained behavioral drift from a user's own historical baseline.
2. Keep raw keystrokes, raw mouse coordinates, and typed text on the user's device.
3. Show the monitored person a calm self-view of status and trends.
4. Let the monitored person opt in to caregiver sharing and revoke access.
5. Notify caregivers only for high-confidence, sustained, multi-signal Tier 2 events.
6. Provide a credible hackathon demo using real local capture plus synthetic longitudinal history.
7. Make the validation boundary explicit: synthetic evaluation tests the pipeline and detector behavior, not clinical effectiveness.

## Non-Goals

- Diagnose dementia, cognitive impairment, or any medical condition.
- Train or ship a supervised diagnostic model.
- Compare one person to a population norm.
- Upload raw text, raw key sequences, raw mouse-coordinate streams, window titles, or document names.
- Treat absence or low usage as evidence of decline.
- Allow covert monitoring by a caregiver.
- Support mobile devices, multilingual analysis, or device migration in the MVP.
- Provide production-grade clinical validation in the hackathon scope.

## Users And Personas

### Monitored Person

The person who installs and uses the Electron desktop app. They grant or decline local capture consent, see their own dashboard, may invite a caregiver, and receive recurring reminder/digest messaging that monitoring is active.

### Caregiver

An invited family member or trusted contact. They can open a read-only magic-link dashboard and may receive Tier 2 email alerts after explicit opt-in by the monitored person.

### Demo Operator

A teammate or judge-facing presenter who runs local or hosted demo flows, seeds synthetic history, injects synthetic drift or recovered dips, and verifies email/dashboard behavior.

### Developer/Research Operator

A contributor who tunes the synthetic harness, detection config, dashboard model, API contracts, and privacy boundary tests.

## Core Product Principles

- Personal baseline only: each user is compared only against themselves.
- Data minimization: raw local activity is transformed into numeric aggregates before upload.
- Plain language: the product talks about steadiness, rhythm, and change, not diagnosis.
- Consent-first: capture starts only after first-run consent; caregiver sharing is opt-in.
- Quiet by default: Tier 0 and calibration states should not alarm users or caregivers.
- Confidence-gated sharing: caregiver alerts require Tier 2, caregiver consent, and deduplication.
- Missing data discipline: absent or thin days are missing evidence, not negative evidence.

## Primary User Journeys

### 1. First Run And Consent

1. User starts the desktop app.
2. App shows a consent/setup screen before any capture, extraction, upload, or self-status polling starts.
3. User reviews what is captured, what stays local, what can be uploaded, and whether caregiver sharing is configured.
4. User grants or declines monitoring.
5. If granted, the app starts the capture pipeline and creates local identity/device state.
6. If declined, capture remains stopped and the user can enable monitoring later.

Acceptance criteria:

- Capture does not start before consent is granted.
- Declining consent stops global input hooks, upload, and self-status polling.
- Consent state is stored locally and not uploaded.
- Setup profile fields are bounded and sanitized.

### 2. Passive Local Capture And Daily Rollup

1. Desktop main process captures keyboard and mouse events through OS-level hooks.
2. Raw events are processed locally into session-level aggregate features.
3. Session records are rolled into daily numeric feature vectors.
4. Desktop stores only local numeric day-state needed for buffering/restart recovery.
5. Desktop uploads the daily aggregate vector to the API.

Acceptance criteria:

- Daily payloads contain only pseudonymous IDs, feature groups, numeric metrics, and quality metadata.
- Payloads never include raw text, key sequences, raw coordinates, window titles, or document names.
- Local day-state contains numeric summaries and key-agnostic timing/speed arrays only.
- Upload uses the configured API base URL and ingestion bearer secret.

### 3. Baseline And Drift Detection

1. API accepts daily feature vectors.
2. API stores or updates the vector for `(user_id, date)`.
3. API replays the user's stored history through the configured detector.
4. Detector waits for the baseline window before surfacing drift.
5. Detector computes per-person drift evidence and persists daily detection results.
6. Self-status and dashboard reads use persisted results or shared replay logic.

Acceptance criteria:

- Detection is per-person and unsupervised.
- The current v2 detector uses a 42-usable-day baseline from `api/config/detection.yaml`.
- Unusable/thin days do not advance baseline, CUSUM, sustain counters, or recovery counters.
- Tier 2 requires multi-signal confirmation from eligible groups, currently keystroke, mouse, and linguistic.
- Usage is visible as context/common-mode information but cannot independently confirm Tier 2.

### 4. Self Dashboard

1. User opens the desktop dashboard after consent.
2. Dashboard shows monitoring status, live aggregate stats, latest upload/readback, trend visualization, group status, and settings.
3. Dashboard uses plain labels: Typing rhythm, Mouse steadiness, Writing clarity, Routine shape, Overall steadiness.
4. Calibration state is shown while there are not enough usable days.
5. Null/unscored days are rendered as gaps or low-confidence data, never as zero decline.

Acceptance criteria:

- Dashboard does not expose raw typed text, key sequences, raw coordinates, or private metadata.
- Status copy stays calm and non-diagnostic.
- The dashboard can render latest vector, history, self-status, dashboard model, and developer/demo views.
- Caregiver disclosure is shown only after a Tier 2 email for the current episode was actually sent.

### 5. Caregiver Invite And Read-Only Access

1. Authenticated monitored person invites a caregiver by email.
2. API creates a caregiver mapping and a hashed-at-rest magic-link token.
3. Raw token is delivered only by email.
4. Caregiver opens `/caregiver/{token}` to view a read-only dashboard.
5. Monitored person can revoke caregiver access.

Acceptance criteria:

- Production invite/revoke routes derive `user_id` from the authenticated user.
- Unknown, expired, and revoked tokens are indistinguishable to callers.
- Caregiver dashboard uses the same dashboard computation as the user view.
- Invite flows distinguish the monitored person's `display_name` from the optional caregiver `caregiver_name` shown as the viewer label.
- Caregiver dashboard exposes only plain-language derived state.
- Revocation is soft and auditable.

### 6. Tier 2 Alerting

1. Detector returns Tier 2 for a sustained multi-signal episode.
2. Alert scheduling checks caregiver mapping and consent.
3. Alert publisher reserves a per-episode dedup key.
4. Email provider sends the Tier 2 caregiver alert.
5. Send result is recorded for disclosure and dedup.
6. Desktop self-status polling can show a gentle notification to the monitored person.

Acceptance criteria:

- No Tier 2 email is sent without caregiver consent.
- A sustained episode sends at most one caregiver email.
- Email copy is non-diagnostic and frames the event as worth a caring conversation/check-up.
- The monitored person can be notified that sharing happened.
- Delivery failures are recorded without exposing secrets or raw payloads.

### 7. Demo And Evaluation

1. Demo operator starts local or hosted API stack.
2. Demo operator runs Electron on Windows.
3. Synthetic history can be seeded through the real ingestion route.
4. Demo endpoints can inject sustained drift or a recovered holiday dip.
5. Mailpit or SES can show caregiver invite, Tier 2 alert, and weekly digest flows.
6. Synthetic harness can run tune/report evaluations with disjoint seed namespaces.

Acceptance criteria:

- Demo endpoints are available only when both `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`.
- Synthetic drift and recovered-dip scenarios are clearly synthetic.
- Evaluation reports state that they validate pipeline/detector behavior in a synthetic world, not clinical effectiveness.
- Tune and report cohorts remain disjoint.

## Functional Requirements

### Desktop App

- FR-D1: Provide a first-run consent/setup gate.
- FR-D2: Start capture only after consent.
- FR-D3: Capture keyboard and mouse events locally using a Windows-first Electron main process.
- FR-D4: Compute session features for keystroke timing, mouse movement/click behavior, usage shape, and local linguistic summaries when text is available.
- FR-D5: Persist local day-state numeric summaries for restart-safe daily rollups.
- FR-D6: Upload daily feature vectors to the API with ingestion auth.
- FR-D7: Read latest daily vector, history, dashboard model, and self-status from the API.
- FR-D8: Poll self-status and show a local Tier 2 disclosure notification when appropriate.
- FR-D9: Provide dashboard, history, settings, detection-explanation, and developer/demo views.
- FR-D10: Support local and hosted API configuration through environment variables.

### API

- FR-A1: Expose a health check.
- FR-A2: Support signup, signin/login, signout, and current-user profile routes.
- FR-A3: Accept daily aggregate feature vectors through `POST /v1/ingest/daily-features`.
- FR-A4: Reject prohibited raw-content fields anywhere in ingestion payload JSON.
- FR-A5: Upsert daily vectors by `(user_id, date)`.
- FR-A6: Persist daily detection results after ingestion.
- FR-A7: Return latest daily vector and full daily-vector history.
- FR-A8: Return self-status and shared dashboard models.
- FR-A9: Support authenticated caregiver invite and revoke flows.
- FR-A10: Render caregiver magic-link dashboard.
- FR-A11: Provide demo-only caregiver, drift injection, holiday-dip injection, Tier 2 email, and weekly digest endpoints.

### Detection

- FR-DET1: Use personal-baseline drift detection, not population scoring.
- FR-DET2: Use only privacy-approved aggregate feature vectors.
- FR-DET3: Maintain calibration until enough usable days exist.
- FR-DET4: Treat absent/thin days as missing data.
- FR-DET5: Produce `tier_0`, `tier_1`, or `tier_2`.
- FR-DET6: Gate Tier 2 on sustained multi-signal evidence.
- FR-DET7: Reset sustained evidence only after recovery to the personal-baseline band.
- FR-DET8: Emit group drift status, composite score, CUSUM levels, episode identity, and recovery-reset markers for downstream views.

### Notifications

- FR-N1: Send caregiver invites by email.
- FR-N2: Send Tier 2 caregiver alerts only when consented and dedup-reserved.
- FR-N3: Send weekly user digests/consent reminders.
- FR-N4: Support Mailpit for local development and Amazon SES for hosted demo.
- FR-N5: Never include raw metrics, raw text, or diagnostic claims in emails.

## Non-Functional Requirements

### Privacy And Safety

- Raw input events and text must remain in desktop memory only.
- Cloud payloads may contain anonymous numeric feature vectors, baseline/detection summaries, caregiver mappings, account/session hashes, alert events, and operational metadata.
- Secrets, raw passwords, raw bearer tokens, raw caregiver tokens, and raw ingestion secrets must never be stored or logged.
- Client-facing errors must avoid stack traces, payload echoes, and sensitive detail.

### Security

- Production traffic must use HTTPS.
- Demo endpoints must be disabled outside local/demo mode.
- Caregiver tokens must be random, hashed at rest, expirable, and revocable.
- User auth sessions must be opaque bearer tokens stored as hashes.
- Production caregiver routes must derive user identity from auth, not request-supplied user IDs.

### Reliability

- Daily uploads should be idempotent by `(user_id, date)`.
- Detection should be best-effort relative to ingestion; a detection fault should not lose the already accepted daily vector.
- Alert dedup state should survive process restart when a database URL is configured.
- Local day-state should allow restart-safe daily rollup.

### Performance

- In-memory synthetic evaluation should run on a laptop-scale environment.
- Desktop capture and aggregation should remain passive and low-noise.
- Any future local embedding or model feature must run only in local/offline batches, not as continuous inference.

### Usability

- Copy must be calm, plain, and non-diagnostic.
- Dashboard labels must be understandable without exposing raw technical metrics as the primary UX.
- Caregiver view must be read-only and framed as context for a conversation.

## Data Requirements

### Feature Groups

- `keystroke`: flight time, hold time, typing speed, correction and pause rates.
- `mouse`: speed, variability, path efficiency, pause behavior, click rate, movement episodes.
- `linguistic`: idea density, lexical richness, pronoun/noun ratio, sentence length, self-correction, optional semantic coherence.
- `usage`: active minutes, session count, session length, routine variability.
- `composite`: derived overall steadiness.

### Allowed Cloud Data

- Pseudonymous user/device identifiers.
- Daily numeric feature vectors.
- Quality metadata.
- Detection summaries and tier history.
- Caregiver contact and consent state.
- Account email/display name, salted password hash, session-token hashes.
- Alert dedup/delivery records.

### Prohibited Data

- Raw text.
- Password-field or sensitive-field content.
- Raw key sequences.
- Reconstructable raw timing traces.
- Raw mouse coordinates.
- Window titles and document names.
- Secrets, API keys, database URLs, raw passwords, or raw tokens.
- Diagnostic claims.

## Success Metrics

### Product/Demo Success

- First-run consent prevents capture before opt-in.
- Real desktop capture produces a daily vector visible through API readback.
- Synthetic stable baseline renders as steady/calibrating.
- Synthetic holiday/recovered dip does not produce Tier 2.
- Synthetic sustained drift escalates through the dashboard and can trigger a caregiver alert in demo mode.
- Caregiver dashboard opens from a magic link and shows read-only derived state.

### Evaluation Success

The committed synthetic evaluation targets are aspirational product targets, not clinical claims:

- Stable cohort: very low Tier 2 false positives with Wilson confidence interval reporting.
- Confound cohort: recovered dips and single-domain/common-mode confounds should avoid Tier 2.
- Drift cohort: sustained multi-domain drift should be detected within a useful time window.
- Every report must identify profile, detector, world config hash, detection config hash, and overrides.

Current repository notes show specificity is stronger than sensitivity; the sensitivity target remains an open product/research gap.

## Release Scope

### Implemented Or Substantially Present

- Electron desktop app with consent gate, capture pipeline, local session/day aggregation, dashboard, history, settings, and self-status polling.
- FastAPI service with auth, ingestion, dashboard, self-status, caregiver invite/revoke, caregiver magic-link dashboard, and demo routes.
- Postgres persistence for daily vectors, detection results, caregiver mappings, caregiver tokens, alert events, auth users, and auth sessions.
- Drift detector v2 wired to ingestion and dashboard/self-status reads.
- Synthetic generator, evaluation harness, and demo seeding path.
- Mailpit and SES notification providers.
- Docker Compose local stack and AWS demo compose stack.

### Known Gaps And Follow-Ups

- Desktop signup/signin UI is not yet the startup path; first-run consent/setup remains the entry screen.
- Detection sensitivity target is not met in the committed evaluation notes.
- Retention/deletion policy is not implemented.
- Production migration automation and rollback procedures are not defined.
- Rate limits are documented as TBD.
- Full production hardening of alert delivery likely needs a queue/worker.
- Clinical validation is future work.

## Product Risks

- Users may overinterpret a Tier 2 event as a diagnosis.
- Synthetic validation may be mistaken for real-world clinical validation.
- Local capture can feel invasive if consent and recurring reminders are weak.
- False positives can create caregiver anxiety.
- False negatives can reduce trust if the product is framed too strongly.
- Raw-data leakage would violate the core product promise.

## Positioning Guidance

Use:

- "early signal"
- "personal baseline"
- "sustained change"
- "typing rhythm"
- "mouse steadiness"
- "writing clarity"
- "worth a conversation"
- "not a diagnosis"

Avoid user-facing claims like:

- "detects dementia"
- "diagnoses impairment"
- "cognitive decline confirmed"
- "risk score compared to peers"
- "absence means decline"
