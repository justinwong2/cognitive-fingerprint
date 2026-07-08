# Project Architecture

## System Overview

Cognitive Fingerprint is a privacy-first, non-diagnostic early-signal system. The desktop app observes normal computer use, extracts aggregate behavioral features on-device, and sends only anonymous numeric feature vectors to the cloud. The React Native phone clone explores app-local finger/touch rhythm as local-only aggregate summaries until a mobile API contract exists. The cloud service stores aggregates, maintains personal baselines, runs drift detection, and sends opt-in caregiver alerts when sustained multi-signal drift crosses the high-confidence tier.

## High-Level Architecture

```mermaid
flowchart TB
    subgraph Desktop["Electron Desktop App"]
        Capture["Keyboard and mouse capture"]
        Features["On-device feature extraction"]
        LocalDash["Local dashboard and session stats"]
        Buffer["Upload buffer"]
        Capture --> Features
        Features --> LocalDash
        Features --> Buffer
    end

    subgraph Mobile["React Native Phone Clone"]
        TouchCapture["In-app touch capture"]
        FingerFeatures["Local finger/touch aggregates"]
        MobileDash["Phone dashboard"]
        TouchCapture --> FingerFeatures
        FingerFeatures --> MobileDash
    end

    subgraph Cloud["Single Host Hackathon Backend"]
        Proxy["Reverse proxy"]
        API["FastAPI service"]
        Detection["Drift detection"]
        Alerts["Alert publisher"]
        DB[("Postgres")]
        Email["Transactional email"]
        Proxy --> API
        API --> Detection
        Detection --> Alerts
        API --> DB
        Detection --> DB
        Alerts --> DB
        Alerts --> Email
    end

    Caregiver["Opt-in caregiver inbox"]

    Buffer -->|"anonymous numeric feature vectors only"| Proxy
    Email --> Caregiver
```

## Desktop Architecture

The desktop app is planned as an Electron application:

- Main process: Windows-first global input hooks, idle/session detection, local feature extraction, optional local embedding batches, upload buffer.
- Renderer process: self-dashboard, per-session stats window, demo controls.
- Local processing: raw events and text content are ephemeral and never leave the device.

Primary feature groups:

- Keystroke timing: hold time, flight time, variability, typing speed, pauses, backspace/delete patterns.
- Timing plus content wedge features: pauses before low-frequency/content words and backspace bursts around word retrieval. These are a stretch feature (M6) and must never block the core pipeline; they are the differentiation story but are the only feature that requires on-device text buffering.
- Linguistic features: idea density, lexical richness, POS ratios, sentence-complexity proxy, filler/indefinite-word rate, self-correction rate, optional semantic coherence.
- Mouse features: movement speed, variability, path efficiency, pause count/duration, click rate, movement count (discrete movement episodes bounded by pauses, not raw hardware samples).
- Low-weight usage features: active minutes, session count, session length distribution, routine shape.

## Mobile Architecture

The phone clone is an Expo React Native application:

- App shell: first-run consent, self-dashboard, live activity view, measurement guide, and settings.
- Local processing: app-local touch events are reduced to aggregate finger/touch summaries in memory.
- Privacy boundary: raw touch coordinates and raw touch paths are ephemeral and are not uploaded.
- API boundary: mobile feature vectors stay local until `docs/API.md` and `docs/SCHEMAS.md` define a supported mobile ingestion schema.

## Backend Architecture

The hackathon backend is a FastAPI modular monolith:

- Ingestion module accepts daily aggregate feature vectors.
- Detection module computes per-person baseline deviation and alert tiers.
- Notification module publishes Tier 2 caregiver alerts and records dedup state.
- Persistence layer stores aggregates, baselines, caregiver mappings, alert events, and operational metadata.

The important boundary is alert publishing. Detection should call a narrow publisher interface. Today that may schedule in-process work; later it can enqueue to Redis/SQS and a worker without changing detection.

## Data Flow

1. The desktop app captures raw keyboard and mouse events locally.
2. The desktop app computes per-session features and rolls them up to daily numeric vectors.
3. Raw events and text are discarded locally after feature extraction.
4. The upload buffer sends daily anonymous numeric vectors to the API.
5. The API validates and stores vectors.
6. Detection updates or compares against the person's baseline using Mahalanobis distance and CUSUM-style persistence.
7. Tier state is exposed to the dashboard.
8. Tier 2 events are deduped and sent to the opt-in caregiver.

Mobile clone data flow is local-only: after consent, the React Native app observes in-app touch events, computes aggregate finger/touch summaries, discards raw touch positions, and renders the phone dashboard without uploading those summaries.

## Detection Model

The MVP detection plan is unsupervised:

- Mahalanobis distance provides a fused overall deviation score from the personal baseline.
- Per-feature or composite CUSUM catches small sustained shifts.
- Multi-signal confirmation gates higher alert tiers.
- Change-point and recovery handling prevents temporary reversible dips from becoming decline alerts.

No supervised diagnostic model is planned for the hackathon.

## Authentication And Authorization

Authentication is not implemented yet. Planned boundaries:

- Device/API authentication for ingestion.
- User/caregiver authorization for dashboard views.
- Demo-only controls isolated behind local/dev configuration.

Document final behavior in `docs/API.md`, `docs/CONFIGURATION.md`, and `docs/DATA_GOVERNANCE.md` once chosen.

## Persistence

Planned persistence is Postgres. Store only approved aggregate data:

- Daily feature vectors
- Baseline statistics and covariance data
- Alert tier history
- Caregiver mappings and consent state
- Alert dedup/cooldown records
- Operational metadata required for reliability

Do not persist raw text, raw key events, raw mouse coordinates, raw touch paths, or sensitive field content.

## External Integrations

Expected integrations:

- Transactional email provider such as Resend, Postmark, or SES
- Optional local embedding runtime for semantic coherence
- Optional managed Postgres provider for production

## Deployment Infrastructure

Hackathon target:

- Single cloud host
- Reverse proxy with TLS termination
- One FastAPI process
- Postgres container or managed Postgres
- Email provider

Current AWS demo target:

- Public Linux host running `deploy/docker-compose.aws.yml`
- Nginx reverse proxy plus one FastAPI container
- Amazon RDS PostgreSQL for aggregates, caregiver access, and alert state
- Amazon SES for caregiver invites, Tier 2 alerts, and weekly digests
- Windows Electron app configured with the public `API_BASE_URL`
- Caregiver magic links configured from the same public `CAREGIVER_BASE_URL`

Future target:

- Stateless API replicas
- Queue-backed alert delivery
- Separate worker
- Managed Postgres

## Security Architecture

The security design is primarily a data-minimization design:

- Raw behavioral data stays on-device.
- Cloud APIs accept only aggregate numeric vectors and alert events.
- Logs must avoid sensitive payloads.
- Consent is required for caregiver visibility.
- UI language must avoid diagnosis or alarming certainty.

See `docs/DATA_GOVERNANCE.md` for the source-of-truth privacy rules.

## Appendix: Key Files

- `CLAUDE.md`: implementation guide for agents
- `AGENTS.md`: condensed guardrails and review checklist
- `docs/README.md`: documentation index and drift-control rules
- `docs/API.md`: API contract reference
- `docs/SCHEMAS.md`: public schema and persistence-shape reference
- `docs/DATA_GOVERNANCE.md`: privacy, storage, logging, consent, and retention rules
- `cognitive-fingerprint-design-doc.md`: original design and decision document
- `cognitive-fingerprint-architecture-hackathon.md`: original hackathon architecture note
