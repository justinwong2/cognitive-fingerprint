# Hackathon MVP Implementation Plan

Status: In progress
Date: 2026-07-04
Last aligned: 2026-07-06

## Source Docs

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`
- `docs/specs/2026-07-04-hackathon-mvp-design.md`

## Slices

Legend: `[x]` done · `[~]` partial · `[ ]` not started.

1. `[x]` API schema validators and synthetic-data fixtures.
   - `DailyFeatureVector` validators + prohibited-field rejection in `api/app/detection/models.py`.
   - Synthetic generators in `api/app/demo/synthetic.py` (baseline, drift, holiday dip).
2. `[~]` Detection core: baseline, Mahalanobis-style composite score, CUSUM persistence, tier mapping.
   - Done: personal baseline (14/21-day), per-feature z-scores → group-mean drift, sustained
     tier_0/1/2 mapping (`api/app/detection/engine.py`).
   - Not done: true **Mahalanobis** composite (covariance) — currently averaged z-scores; and
     real **CUSUM** — currently a consecutive-drift-day counter, not a cumulative sum with slack.
3. `[x]` API ingestion and dashboard endpoints.
   - `POST /v1/ingest/daily-features`, `GET /v1/users/{id}/dashboard` (`api/app/routes/ingestion.py`).
4. `[x]` Alert publisher with demo email provider and dedup state.
   - Publisher + per-episode dedup (`api/app/notifications/publisher.py`, `api/app/db/alerts.py`).
   - Providers: Mailpit (dev) + Amazon SES (real), Mailpit mirror (`api/app/notifications/provider.py`).
   - Detection→Tier 2 auto-trigger + user↔caregiver map & consent
     (`api/app/notifications/alerting.py`, `caregivers.py`, `api/app/db/caregivers.py`).
5. `[ ]` Desktop scaffold with local session stats and synthetic dashboard.
   - Only an Electron window shell exists (`desktop/src/main/`, renderer prints "Runtime ready").
   - No capture hooks, feature extraction, session stats, or dashboard rendering yet.
6. `[ ]` Desktop upload client and demo controls.
   - `desktop/src/sync/` and `desktop/src/features/` are still empty scaffolds.
7. `[~]` End-to-end demo flow: stable baseline, holiday dip, sustained drift, Tier 2 email.
   - Server-side end-to-end works today via demo endpoints: `register-caregiver` → `inject-drift`
     → Tier 2 → deduped caregiver email; `inject-holiday-dip` demonstrates the no-alarm beat.
   - Not done: driving the same flow from real desktop capture/upload (blocked on slices 5–6).

## Current Status Summary

The API/cloud half of the architecture (ingestion → detection → alert publishing → email, with
Postgres persistence and Nginx proxy) is implemented and demoable through the demo endpoints. The
Electron desktop half (capture, feature extraction, upload buffer, self-dashboard, demo controls)
is not started beyond a window shell. Remaining detection-depth work (Mahalanobis, true CUSUM) is
deferred and does not block the hackathon demo.

Next up (highest leverage for a fuller demo): slice 5 (desktop capture + local session stats), then
slice 6 (upload client + demo controls) to close slice 7 from a real device.

## Verification Plan

- Unit tests for schema validation and prohibited fields.
- Unit tests for drift/tier transitions.
- API tests for ingestion, dashboard, and demo gating.
- Alert tests for dedup and provider adapter behavior.
- Desktop tests for upload payload shape and demo-mode gating.

## Open Questions

- Final auth approach for hackathon ingestion. (Open: `INGESTION_AUTH_SECRET` exists in config
  but ingestion is not yet enforcing it.)
- Email provider for demo. (Resolved: Mailpit for dev capture, Amazon SES for real delivery, with
  optional Mailpit mirror. Note: architecture diagram still labels this "Resend".)
- Whether semantic coherence is included in the MVP or remains optional. (Open: gated by desktop
  `FEATURE_SEMANTIC_COHERENCE`; depends on slice 5.)
- Consent flow depth for the hackathon demo. (Resolved for demo: `consent` on the caregiver
  mapping gates sends; seeded via demo `register-caregiver`. Real onboarding/consent still future.)
