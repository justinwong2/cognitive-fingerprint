# Data Governance

This document is the source of truth for privacy, consent, storage, logging, retention, and data-boundary rules.

## Data Classification

| Class | Examples | Allowed Location | Notes |
|-------|----------|------------------|-------|
| Raw input events | Key down/up events, mouse movement coordinates, click coordinates, touch coordinates, touch paths | Device memory only | Ephemeral; never uploaded |
| Text content | Typed words, sentences, documents, field values | Desktop memory only | Process locally, then discard |
| Local derived features | Per-session timing, linguistic, mouse, usage, finger, and touch features before upload | Device local storage if needed for buffering | Must contain no recoverable raw text, key sequence, or raw touch path |
| Cloud feature vectors | Daily anonymous numeric aggregates | API/Postgres | Allowed cloud payload |
| Baseline statistics | Means, standard deviations, covariance, CUSUM state | API/Postgres | Allowed if tied to pseudonymous user/device id |
| Alert events | Tier, timestamp, evidence summary, dedup state | API/Postgres, email summary | Avoid diagnostic wording |
| Caregiver data | Email address, relationship, consent state | API/Postgres | Requires explicit opt-in flow |
| Account credentials | User email, display name, password hash, bearer session-token hash | API/Postgres | Passwords and raw session tokens are never stored |
| Operational logs | Request ids, counts, status, errors | Desktop/API logs | Must not include raw text/events or secrets |

## Data Flow

1. Desktop captures raw keyboard and mouse events.
2. Desktop derives per-session features and daily numeric aggregates.
3. Desktop discards raw events and text after local processing.
4. Desktop uploads only anonymous numeric feature vectors and alert events.
5. API stores aggregates, baselines, consent/caregiver mappings, and alert dedup state.
6. API sends high-confidence opt-in caregiver alerts through email.

Mobile clone note: the React Native app captures only in-app touch interactions
after consent, derives aggregate finger/touch summaries locally, and does not
upload mobile feature vectors until the API schema explicitly supports them.
Raw touch coordinates and raw touch paths are ephemeral calculation inputs only.

M1 live-stats note: the Electron main process may normalize transient keycodes,
buttons, coordinates, and timestamps in memory so local feature subscribers can
compute timing aggregates. The renderer live-stats IPC channel receives only
aggregate counts, rates, and summary statistics.

M1 day-state note: the Electron app may persist closed-session numeric summaries
and sorted, key-agnostic interval/speed samples in `userData/day-state/` so a
mid-day restart can still roll up today's daily vector. These files are local
only and must not include text, keycodes, key sequences, buttons, raw mouse
coordinates, window titles, or document names.

## Allowed Persistence

Desktop may persist:

- Upload buffer records containing numeric feature vectors only
- Closed-session numeric rollup records in `userData/day-state/`
- Local app settings
- Demo synthetic data
- Local model assets
- Non-sensitive operational logs

Mobile may persist:

- Local app settings
- Aggregate numeric finger/touch summaries for local demo display
- Non-sensitive operational logs

Cloud may persist:

- Pseudonymous user/device identifiers
- Daily numeric feature vectors
- Baseline statistics
- Alert tier history
- Caregiver email/contact fields
- Consent state and audit timestamps
- User account email/display name, salted password hash, and session-token hashes
- Alert deduplication and cooldown state
- Non-sensitive operational metadata

## Prohibited Persistence

Do not persist, upload, log, email, or expose:

- Raw text typed by the user
- Password field content or sensitive field content
- Raw key sequences
- Raw key timing traces that could reconstruct text
- Raw mouse coordinate streams
- Raw touch coordinate streams or raw touch paths
- Full foreground window titles or document names
- Secrets, API keys, database URLs, or auth tokens
- Raw passwords or raw bearer session tokens
- Diagnostic claims or labels such as "has dementia"

## Logging And Error Handling

Logs may include:

- Request ids
- Endpoint names
- HTTP status codes
- Validation failure categories
- Detection tier transitions
- Alert send/dedup outcomes
- Counts and coarse timing

Logs must not include:

- Full request payloads for ingestion
- Raw feature arrays unless explicitly scrubbed and approved
- Caregiver email addresses outside secure audit logs
- Secrets or tokens
- Stack traces returned to clients
- Raw touch coordinates or paths

Client-facing errors should be generic and actionable. Internal errors should carry a correlation id for debugging.

## Consent And Caregiver Access

The monitored person must understand:

- The app runs passively on their device.
- Raw text and raw events stay on-device.
- Anonymous numeric scores may be uploaded.
- A selected caregiver may receive high-confidence alerts.
- They can see or manage the caregiver relationship.

Do not design flows that allow covert installation by a caregiver.

### Consent-to-capture (device-local)

The desktop app must not capture, extract, or upload anything until the monitored person
accepts the first-run consent screen. This decision is stored locally in the Electron
`userData` directory (`consent/consent-state.json`) and is **never uploaded** — it gates the
local pipeline only. Declining leaves the global input hook, upload buffer, and self-status
polling stopped; the person can turn monitoring on later from the same screen. This is
separate from caregiver-notification consent (`caregiver_mappings.consent` in the API).

The weekly user digest is the recurring consent reminder. It goes to the monitored person,
not the caregiver, and says monitoring is on, whether caregiver dashboard sharing is active,
and where to manage the dashboard/access. It must contain only plain-language status copy and
links, not raw metrics or detailed trend data.

### Caregiver access (magic-link tokens)

A caregiver's read-only dashboard access is granted by an unguessable magic-link token — the
token is the caregiver's only credential. Governance rules:

- Store only the SHA-256 hash of the token, never the raw value; the raw token lives only in
  the emailed link.
- Tokens carry an expiry (`CAREGIVER_TOKEN_TTL_DAYS`) and support soft-revoke (`revoked_at`)
  so the monitored person can end access at any time and access history stays auditable.
- Unknown, expired, and revoked tokens are indistinguishable to the caller (one calm "link
  isn't active" response) so a token's prior existence is never revealed.
- The caregiver view exposes only plain-language derived state (tier framing, plain signal
  labels, a coarse trend) — never raw statistics, raw text, or a cross-person score.
- Never log the raw token or the caregiver email address.

## Retention And Deletion

Retention is not implemented yet. Until a policy is chosen:

- Treat raw data as ephemeral and never retained.
- Keep aggregate feature data only as long as needed for baseline and dashboard behavior.
- Keep alert history only as long as needed for deduplication, auditability, and user trust.
- Support deletion of user/caregiver relationships and associated aggregate data before production use.

## Transport And Storage Security

Production requirements:

- HTTPS for all desktop-to-API traffic.
- Encrypted database storage or managed Postgres encryption.
- Secrets stored outside the repository.
- Principle-of-least-privilege database and email credentials.
- Demo endpoints disabled outside demo/local modes.

## Source References

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`
- `ARCHITECTURE.md`
- `docs/API.md`
- `docs/SCHEMAS.md`
