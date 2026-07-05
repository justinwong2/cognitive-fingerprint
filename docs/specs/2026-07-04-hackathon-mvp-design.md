# Hackathon MVP Design

Date: 2026-07-04
Status: Draft
Scope: Full-stack

## Context

Cognitive Fingerprint is a passive, privacy-first, non-diagnostic early-signal product. The hackathon MVP should show that passive capture is technically real, that privacy boundaries are clear, and that sustained synthetic drift can be detected and escalated without claiming diagnosis.

## Goal

Build a demoable vertical slice:

1. Desktop app shows live local capture/session statistics without exposing typed content.
2. Synthetic longitudinal data shows a stable baseline.
3. Drift detection distinguishes a temporary recovered dip from sustained decline-like drift.
4. Dashboard shows plain-language trend and tier changes.
5. Tier 2 triggers an opt-in caregiver email in demo mode.

## Constraints That Shape The Design

- No clinical labels are available.
- No supervised diagnostic model is in scope.
- Raw text and raw input events must remain on-device.
- Baseline establishment is required before detection can begin.
- Synthetic data should be clearly labelled as synthetic.
- Demo controls must not be available in production mode.

## Design

### Desktop

- Electron app with main process for capture and feature extraction.
- Renderer displays the self/caregiver dashboard, session stats, and demo controls.
- Local capture proves real input hooks work.
- Classic NLP features are MVP default.
- Optional semantic coherence uses a small local embedder if time permits.

### Dashboard View

The envisioned dashboard is one operational view shared by the monitored user and caregiver, with only cosmetic copy differences later:

- Current state card using non-diagnostic language, such as "worth a gentle check-in."
- Overall steadiness trend chart over recent weeks or months.
- Plain-language feature group cards for typing rhythm, writing clarity, mouse steadiness, and routine shape.
- Demo timeline showing stable baseline, recovered holiday dip, and sustained multi-signal shift.
- Local session summary limited to aggregate status, never typed content or raw events.
- Caregiver access panel showing who can view the dashboard.

The first renderer prototype uses typed synthetic data and does not yet connect to the API. It is a design review target for M4 while capture, ingestion, detection, and persistence are still separate implementation slices.

### API

- FastAPI accepts daily aggregate feature vectors.
- Detection computes Mahalanobis composite deviation and CUSUM-style persistence.
- Tier state is stored and exposed to the dashboard.
- Tier 2 creates an alert event and sends caregiver email through a provider.

### Data

- Stable 8-week synthetic baseline.
- Temporary holiday dip that recovers and does not alert.
- Sustained week-9 drift that escalates through tiers.

## Data Contract

Canonical schema docs:

- `docs/SCHEMAS.md#dailyfeaturevector`
- `docs/SCHEMAS.md#detectionresult`
- `docs/SCHEMAS.md#alertevent`
- `docs/SCHEMAS.md#dashboardsummary`

## Files Expected To Change

Initial implementation is expected to add:

- `desktop/package.json`
- `desktop/src/main/`
- `desktop/src/renderer/`
- `desktop/src/features/`
- `desktop/src/sync/`
- `api/pyproject.toml`
- `api/app/main.py`
- `api/app/routes/`
- `api/app/detection/`
- `api/app/db/`
- `api/app/notifications/`
- `docker-compose.yml` or equivalent local development setup


## Rollout Notes

Hackathon rollout is demo-only. Before real users:

- Implement explicit consent and caregiver management.
- Implement real auth.
- Define retention/deletion policy.
- Add migration automation.
- Add production deployment and rollback procedures.

## Out Of Scope

- Clinical diagnosis or medical claims.
- Supervised classifier training.
- Multilingual/code-switching support.
- Phone/tablet migration handling.
- Input-device change correction.
- Full missing-data plumbing beyond clearly labelled synthetic data.
