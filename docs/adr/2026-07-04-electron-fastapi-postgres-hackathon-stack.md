# ADR: Use Electron, FastAPI, And Postgres For The Hackathon Stack

Date: 2026-07-04
Status: Accepted

## Context

The MVP needs to prove three things quickly:

1. Passive desktop capture is real.
2. Raw content stays on-device.
3. Longitudinal aggregate features can drive a non-diagnostic drift signal and caregiver notification.

The team needs a stack that is fast to build during a hackathon while preserving a credible upgrade path.

## Decision

Use:

- Electron for the Windows-first desktop app.
- Python/FastAPI for the remote API.
- Postgres for feature aggregates, baselines, caregiver mappings, alert history, and dedup state.
- In-process background delivery for hackathon alerts, behind an alert-publisher boundary.
- Transactional email for opt-in caregiver alerts.

## Consequences

Benefits:

- Electron keeps local capture, local NLP, and UI in a JavaScript/Node ecosystem.
- FastAPI gives quick API development and access to Python scientific tooling.
- Postgres keeps the hackathon and production database story aligned.
- A narrow alert-publisher boundary allows later queue-backed workers without rewriting detection.

Tradeoffs:

- Electron has higher bundle size and memory footprint than Tauri.
- In-process alert delivery is not durable across process crashes.
- A single API process is not horizontally scalable.
- Authentication and consent flows still need explicit implementation before real users.

## Alternatives Considered

- Tauri desktop app: better production footprint, but Rust/native integration cost is too high for the hackathon team.
- Everything on-device: stronger locality, but cannot support remote caregiver alerts or dashboard access.
- Fully distributed backend with queue and workers: better durability and scale, but slower to build for the demo.
- Supervised diagnostic model: not viable without labels and not aligned with the non-diagnostic product stance.

## Follow-Up

- Define real auth and consent flows before production use.
- Add queue-backed alert delivery when alert durability matters.
- Add managed Postgres and migration automation before real deployment.
- Revisit Tauri only after the Electron MVP validates the product path.
