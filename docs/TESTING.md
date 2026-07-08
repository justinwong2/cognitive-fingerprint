# Testing Methodology

This document defines how future tests should be shaped in Cognitive Fingerprint. It is a methodology guide, not a complete test inventory. Add specific test cases beside the behavior they protect as implementation slices land.

The goal is not simply to have tests. The goal is a suite that makes the product's promises executable: raw activity stays local, cloud payloads contain only approved aggregates, drift is measured against a personal baseline, demo shortcuts stay isolated, and alerting remains opt-in, deduped, confidence-gated, and non-diagnostic.

## Testing Taste

Prefer tests that protect observable behavior, contracts, policies, and trust boundaries.

A good test should:

- Prove one product promise or technical contract.
- Use realistic boundary data without including prohibited raw content.
- Assert important absences as well as presences, especially for sensitive data.
- Avoid real network calls, real email delivery, real cloud services, real credentials, and wall-clock timing.
- Clean up mutated process state, dependency overrides, feature flags, stores, environment variables, mocks, and temporary files.
- Fail with enough context to guide the next edit.
- Use domain language such as "daily feature vector", "personal baseline", "sustained drift", "caregiver alert", and "demo-only" rather than implementation trivia.

Avoid tests that:

- Reproduce implementation line by line.
- Assert that a mock was called without checking the behavior visible at the boundary.
- Depend on test order, real time, local machine state, or installed secrets.
- Use broad snapshots where field-level contract assertions would be clearer.
- Treat absence or low usage as evidence of decline.
- Encode diagnostic wording or cross-person scoring as accepted behavior.

## Source Documents

Tests should reinforce the canonical docs, not create a second source of truth.

Use these documents to decide what behavior is contractual:

- `docs/DATA_GOVERNANCE.md` for privacy, storage, logging, consent, and data-boundary rules.
- `docs/API.md` for HTTP contracts, auth expectations, demo endpoint constraints, and error shape.
- `docs/SCHEMAS.md` for public payloads, persistence shapes, machine values, and prohibited fields.
- `docs/CONFIGURATION.md` for runtime modes, feature flags, and environment variables.
- `ARCHITECTURE.md` for system boundaries and deployment shape.
- Relevant specs and ADRs for implementation-specific decisions.

When behavior changes, update the relevant canonical doc and the tests in the same change.

## Test Layers

Use layers so each test has a clear reason to exist.

### Pure Domain Tests

Use pure unit tests for deterministic logic that does not need the FastAPI app, Electron runtime, filesystem, database, or browser.

Good candidates include:

- Feature aggregation and normalization.
- Baseline statistics.
- Drift scoring.
- Persistence and recovery filters.
- Tier transition rules.
- Alert cooldown and dedup key calculation.
- Plain-language label mapping.

These tests should be fast, table-driven where useful, and independent of runtime configuration except where configuration is the behavior under test.

### Schema And Contract Tests

Use contract tests for public request and response shapes. These tests should freeze field names, required fields, enum values, validation behavior, and backward-compatibility expectations.

For Cognitive Fingerprint, contract tests are especially important around:

- Daily aggregate feature uploads.
- Dashboard summaries.
- Detection results.
- Alert events.
- Error responses.
- Runtime mode and demo endpoint availability.

Contract tests should assert that prohibited raw fields are rejected or ignored according to the documented contract, and that client-facing errors do not echo sensitive input.

### Boundary And Privacy Tests

Boundary tests are first-class in this repository. Any behavior that crosses from desktop to API, mobile touch capture to local aggregates, API to persistence, persistence to dashboard, or detection to notification should have tests for what may cross and what must not cross.

Protect these boundaries:

- Raw desktop events and text stay on-device.
- Raw mobile touch coordinates and touch paths stay inside the app-local calculation boundary.
- Upload payloads contain anonymous numeric aggregates only.
- API persistence excludes raw keystrokes, raw mouse coordinates, raw touch coordinates, raw text, private titles, document names, secrets, and sensitive logs.
- Logs include coarse operational facts, not payload dumps.
- Caregiver alerts include only approved, non-alarming summaries.
- Demo-only controls and endpoints are unavailable outside local or demo modes.

Use sentinel values for sensitive input when helpful, and assert they are absent from API responses, logs, stored records, emails, and renderer-visible state.

### Route And Service Tests

API route tests should use in-process FastAPI clients and dependency overrides. They should assert HTTP behavior: status code, canonical response body, validation shape, auth behavior, and absence of forbidden data.

Desktop service tests should exercise API client behavior, upload-buffer validation, retry classification, URL construction, auth headers, and malformed server responses without making real network calls.

Mobile service tests should exercise the aggregate-only touch/finger boundary without launching a simulator. Keep raw coordinates confined to the pure extractor input and assert snapshots/vectors expose no raw points or paths.

Route and service tests should not retest every pure edge case. They should trust lower-level domain tests and focus on boundary contracts.

### Integration Workflow Tests

Use in-process integration tests for workflows where multiple components must cooperate.

Good workflow tests prove that:

- A daily feature vector can be accepted, stored, and surfaced without leaking prohibited data.
- Detection distinguishes temporary recovered dips from sustained drift.
- Tier 2 alert publishing stays behind consent, confidence, deduplication, and cooldown gates.
- Dashboard responses use plain, non-diagnostic language.
- Demo drift paths operate only on synthetic/demo records.

Patch external seams such as databases, email providers, system hooks, and network calls unless the test is explicitly scoped to that adapter.

### Cross-Stack Parity Tests

When the API and desktop duplicate a vocabulary or schema, prefer generated types or shared schemas. If generation is not available, add a narrow parity test that fails with a clear message telling the developer which two places drifted.

Parity tests are appropriate for:

- Alert tier values.
- Feature group identifiers and plain-language labels.
- Schema version values.
- Client/server payload field names.
- Demo mode feature flags.

Do not add broad text-scraping parity tests where a generated contract or focused assertion would be clearer.

## Synthetic Data And Evaluation Harness

The authoritative M2 spec is
`docs/specs/2026-07-05-synthetic-data.md`. The harness is the middle layer of
the validation story: literature validates the signals, synthetic evaluation
validates the detector, and clinical validation is future work.

Synthetic evaluation can test:

- **Pipeline correctness** - CUSUM accumulates, tiers transition, and future
  hysteresis/dedup/cooldown behavior can be checked against streamed timelines.
- **Threshold sanity** - stable and confound cohorts give quantified
  false-positive rates under a messy but repeatable world.
- **Discrimination** - drift-shaped patterns should escalate while
  confound-shaped dip-and-recover patterns should not.

Synthetic evaluation cannot test whether real cognitive decline actually looks
like the generator's output. No synthetic setup fixes that; docs, demos, and
reports must state the boundary plainly.

Protect these anti-leakage rules in tests:

- Never tune and report on the same generated users. `evaluate --profile tune`
  and `evaluate --profile report` must stay disjoint, with seeds owned by code
  rather than YAML or CLI flags.
- Keep the generator world-first, not detector-first. World/injection modules
  model per-user heterogeneity, weekday/weekend structure, autocorrelated noise,
  correlated features, outliers, irregular hidden-state drift ramps, and
  confounds that never reference detector thresholds.

Current synthetic-evaluation tests should cover deterministic generation,
schema compatibility with `DailyFeatureVectorRequest`, absence/thin-day
handling, drift and confound ground truth, metric math, import guards, and
`seed-demo` payload/privacy/error behavior.

## Detection Engine

The authoritative M3 spec is
`docs/specs/2026-07-06-detection-engine.md`. Detection testing deliberately
splits mechanics from effectiveness.

Mechanics belong in automated tests. These tests use small injected fixture
configs and hand-built timelines so they prove detector rules without depending
on the frozen tuned file. Cover:

- Baseline freeze, SD floors, covariance shrinkage, inverse guards, and refusal
  to score before enough usable days arrive.
- Direction-corrected z-scores, Mahalanobis distance, and the empirical
  composite reference.
- CUSUM accumulation, draining, two-sided mode for ambiguous metrics, alarm
  thresholds, and reset.
- Group aggregation, usage ineligibility for multi-signal Tier 2, sticky tier
  transitions, recovery-reset, and episode identity.
- Thin or absent days as missing data, never decline evidence.
- Harness detector selection, detection-config hashes, `--set` overrides, and
  seed protections.

Effectiveness does not belong in CI assertions. No test should read
`api/config/detection.yaml` and assert false-positive rate, time-to-detection,
or minimum-detectable-drift targets. Those numbers live only in labeled
synthetic evaluation reports that include the profile, detector name, world
config hash, detection config hash, and applied overrides. Retuning the frozen
file should require rerunning the tune/report workflow, not rewriting mechanics
tests.

## Backend Methodology

API tests live under `api/tests/` and should use pytest markers from `api/pyproject.toml` to describe intent, such as `api`, `integration`, `security`, `privacy`, `detection`, and `notifications`.

Use pytest fixtures for:

- Valid aggregate feature payloads.
- Payloads with prohibited raw fields.
- Runtime mode and feature-flag overrides.
- Dependency overrides for auth, stores, clocks, and notification publishers.
- Resetting process-global state after each test.

Keep external services out of routine tests. Database, email, and auth providers should be represented by fakes or dependency overrides unless a focused adapter test needs to prove serialization or error mapping.

When adding API behavior, include tests at the smallest useful layer first, then add a route or integration test for the public contract.

## Desktop Methodology

Desktop tests live under `desktop/tests/` until a more specific colocated structure is introduced. Pure TypeScript logic should run in Node. Renderer or component tests may use a DOM test environment once a renderer framework lands.

Desktop tests should make the local privacy boundary concrete:

- Capture adapters may see raw local events, but extraction and upload boundaries must not expose raw content.
- Feature extractors should emit aggregate values and quality metadata, not reconstructable traces.
- Upload-buffer records should match `docs/SCHEMAS.md` and exclude prohibited fields.
- Demo controls should be gated by runtime mode and disabled in production mode.
- Local logs should avoid typed text, raw event streams, private titles, and secrets.

Keep OS hooks and Electron APIs behind small adapters so most behavior can be tested without launching Electron or depending on a particular Windows desktop state.

## Mobile Methodology

Mobile tests live under `mobile/tests/`. Pure TypeScript logic should run in Node; React Native UI behavior can be added later with a dedicated renderer test harness if the app grows past the current Expo prototype.

Mobile tests should make the phone privacy boundary concrete:

- Touch extractors may receive transient local positions, but snapshots and vectors must expose aggregate numbers only.
- The mobile signal group is `finger`; phone code should not present it as desktop typing behavior.
- Mobile aggregate vectors are local-only until the API and schema docs define a mobile contract.
- Low activity should remain incomplete context, not evidence of decline.

## Error Handling And Redaction

Error handling tests should cover both presence and absence.

Assert that client-facing errors include:

- A stable error code.
- A generic, actionable message.
- A request or correlation id when intended.

Assert that client-facing errors, logs, and notifications do not include:

- Raw text.
- Raw key sequences.
- Raw mouse coordinates.
- Window titles or document names.
- Secrets, tokens, or database URLs.
- Stack traces or raw upstream exception text.
- Diagnostic claims.

Validation errors should identify the category of problem without echoing sensitive payload values.

## Test Data

Use realistic synthetic data, clearly labelled as synthetic where it appears in payloads or UI.

Prefer:

- Pseudonymous user and device identifiers.
- Aggregate numeric values.
- Dates that represent baseline, temporary dip, recovery, and sustained drift scenarios.
- Quality metadata that distinguishes usable days from missing or low-usage days.

Do not use real personal text, real caregiver email addresses, real credentials, or raw event sequences in committed tests.

## Configuration And Modes

Tests that depend on runtime mode should set the mode explicitly.

Cover these mode rules as behavior is implemented:

- Demo flags are disabled by default.
- Demo endpoints and controls are unavailable in production mode.
- Optional local-only features do not change cloud payload contracts.
- Missing required production configuration fails safely.
- Secrets are never printed, logged, or returned to clients.

Reset environment overrides after each test.

## Running Tests

Run the relevant subproject tests before finishing a change.

API:

```bash
cd api
uv run pytest
```

Desktop:

```bash
cd desktop
npm run test
```

Mobile:

```bash
cd mobile
npm run test
```

For cross-cutting changes after dependencies are installed:

```bash
bash ./scripts/check.sh --skip-install
```

Use targeted tests during development, then run the relevant full subproject gate before handing off.

## Maintenance Rules

When adding a feature:

- Start with the behavior's contract and trust boundary.
- Add pure domain tests for deterministic calculations.
- Add route or service tests for public behavior.
- Add privacy/redaction tests if data crosses a boundary.
- Add integration tests only where cooperation between components is the point.

When changing a public schema:

- Update `docs/SCHEMAS.md`.
- Update `docs/API.md` if the schema is exposed over HTTP.
- Update API contract tests.
- Update desktop client validation or type tests.
- Add a parity test if duplicated values remain.

When changing detection:

- Test against personal baseline behavior, not population scoring.
- Test missing or low-usage data as missing data.
- Test temporary recovered dips separately from sustained drift.
- Test tier transitions without diagnostic language.

When changing alerting:

- Test opt-in consent.
- Test confidence and multi-signal gating.
- Test deduplication and cooldown.
- Test the detection-to-alert-publishing boundary.
- Test that alert copy remains non-alarming and non-diagnostic.

When changing data handling:

- Test what is accepted.
- Test what is rejected.
- Test what is stored.
- Test what is not stored.
- Test what is not logged, emailed, or displayed.
