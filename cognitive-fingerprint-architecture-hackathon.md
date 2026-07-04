# Cognitive Fingerprint — Hackathon Architecture

*Companion to the target architecture doc. This is the **build-it-in-3-days** version. The original diagram stands as the future/scale end-state; this is what actually runs for the demo.*

---

## Hackathon diagram

```mermaid
flowchart TB
    subgraph CLIENT["User's Machine — Electron App (distributed installer)"]
        direction TB
        CAP["Capture layer<br/>keyboard + mouse hooks (uiohook-napi)"]
        FEAT["Edge feature extraction<br/>on-device NLP + optional embedder<br/>raw events + text NEVER leave"]
        LOCAL["Local self-dashboard<br/>+ per-session stats<br/>(also framed as the family view for the demo)"]
        BUF["Upload buffer<br/>batch + retry if offline"]
        CAP --> FEAT
        FEAT --> LOCAL
        FEAT --> BUF
    end

    subgraph CLOUD["Single Host — docker compose (one box)"]
        direction TB
        NGINX["nginx reverse proxy<br/>TLS termination + routes /v1 + serves static"]

        subgraph API["FastAPI — single uvicorn worker, versioned /v1"]
            direction TB
            ING["Ingestion module"]
            DET["Detection module<br/>z-score → Mahalanobis → CUSUM → tiers"]
            BG["BackgroundTasks<br/>in-process email send<br/>(no broker)"]
            ING --> DET
            DET -->|"Tier 2 event"| BG
        end

        DB[("PostgreSQL (container)<br/>features, per-person baselines,<br/>user↔caregiver map,<br/>alert + dedup state")]
        MAIL["Email send<br/>Mailpit (dev) / Resend (demo)"]

        NGINX --> API
        API --> DB
        BG -->|"dedup check + record sent"| DB
        BG --> MAIL
    end

    subgraph CARE["Family Member"]
        direction TB
        INBOX["Email inbox"]
    end

    BUF -->|"anonymous numeric<br/>feature vectors only"| NGINX
    MAIL --> INBOX

    classDef client fill:#e8f4f8,stroke:#2980b9,color:#1a1a1a
    classDef cloud fill:#eafaf1,stroke:#27ae60,color:#1a1a1a
    classDef care fill:#fdf2e9,stroke:#e67e22,color:#1a1a1a
    class CLIENT,CAP,FEAT,LOCAL,BUF client
    class CLOUD,NGINX,API,ING,DET,BG,DB,MAIL cloud
    class CARE,INBOX care
```

---

## The privacy line is unchanged

Only **anonymous numeric feature vectors + alert events** cross from client to cloud. Raw keystrokes, mouse coordinates, and text never leave the device. Simplifying the *server* side doesn't touch this — feature extraction stays pinned to the client for exactly the same reason as before.

---

## What changed vs the target architecture

| Target (future end-state) | Hackathon version | Why it's safe to collapse |
|---|---|---|
| API Gateway / Load Balancer | **nginx reverse proxy** (one host) | TLS termination + routing + static serving. No horizontal scaling to balance yet. |
| N stateless API replicas | **Single uvicorn worker** | One process keeps in-process background work + any in-memory state correct. |
| Redis / SQS message broker | **FastAPI `BackgroundTasks`** (in-process) | Same seam — detection publishes an event, something delivers it. Swapping in a broker later is a localized change; detection is untouched. |
| Separate notification worker container | **Same process, background task** | Delivery just runs after the response returns. |
| Dedup / alert state in Redis | **Postgres `alerts` table** | Dedup needs a place to record "already alerted this episode," not a broker. Survives restarts. |
| Deployed SPA family dashboard (Vercel/S3) | **Electron dashboard framed as the family view** | Per MVP scope — skip the deployed SPA. |
| Managed Postgres (RDS/Supabase) | **Postgres container in compose** | Same engine, ORM-backed, so prod swap is config only. |

---

## The one seam to protect

Detection calls something like `publish_alert(user_id, tier)`. Today that schedules a `BackgroundTask`; tomorrow it enqueues to Redis and a separate worker drains it. **Detection never changes either way.** Keeping that boundary clean is what lets the hackathon build and the target architecture be the same codebase at different maturity.

---

## Honest limitations to state in the pitch

- **No durability on in-flight alerts** — a process restart mid-send loses the task. Acceptable for the demo; the broker in the target diagram is exactly what fixes it.
- **Single worker** — in-memory background work doesn't distribute across processes. Fine at demo scale; the stateless-replica story is the upgrade path.
- **Pitch line:** "It runs as a single-process modular monolith today with in-process async delivery, but every seam — ingestion, detection, alert publishing, the dashboard API — is already a clean boundary, so it scales to the queue-backed distributed deployment without a rewrite."
