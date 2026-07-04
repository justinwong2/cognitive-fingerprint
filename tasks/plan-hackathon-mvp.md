# Hackathon MVP Implementation Plan

Status: Draft
Date: 2026-07-04

## Source Docs

- `cognitive-fingerprint-design-doc.md`
- `cognitive-fingerprint-architecture-hackathon.md`
- `docs/specs/2026-07-04-hackathon-mvp-design.md`

## Slices

1. API schema validators and synthetic-data fixtures.
2. Detection core: baseline, Mahalanobis-style composite score, CUSUM persistence, tier mapping.
3. API ingestion and dashboard endpoints.
4. Alert publisher with demo email provider and dedup state.
5. Desktop scaffold with local session stats and synthetic dashboard.
6. Desktop upload client and demo controls.
7. End-to-end demo flow: stable baseline, holiday dip, sustained drift, Tier 2 email.

## Verification Plan

- Unit tests for schema validation and prohibited fields.
- Unit tests for drift/tier transitions.
- API tests for ingestion, dashboard, and demo gating.
- Alert tests for dedup and provider adapter behavior.
- Desktop tests for upload payload shape and demo-mode gating.

## Open Questions

- Final auth approach for hackathon ingestion.
- Email provider for demo.
- Whether semantic coherence is included in the MVP or remains optional.
- Consent flow depth for the hackathon demo.
