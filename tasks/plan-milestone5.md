# Plan — Milestone 5: Caregiver Loop, Consent, and Access

Status: Complete for hackathon M5 demo scope; production auth/onboarding basic slice added — signup/signin bearer sessions plus authenticated caregiver invite/revoke
Date: 2026-07-07
Owner: ppeixinn
Source: `cognitive-fingerprint-design-doc.md` §16 (M5); `docs/DATA_GOVERNANCE.md` (Consent
And Caregiver Access), `docs/API.md`, `docs/SCHEMAS.md`, `docs/CONFIGURATION.md`

## 1. Goal

Close the human loop around the signal: the monitored person **opts in with eyes open**
before anything is captured, and can **grant, see, and revoke** a caregiver's read-only
access. This is the anti-covert milestone — nothing about the user happens behind their back.

Scope of the original plan was the two unbuilt M5 pieces the team picked up:

1. **First-run consent gate** (desktop) — addressed to the user; blocks capture/upload until accepted.
2. **Caregiver invite → magic-link read-only dashboard + revoke** (API + server-rendered HTML).

The Tier 2 caregiver email, dedup/cooldown, gentle Tier 2 desktop notification
(with sharing disclosure), and weekly user digest demo trigger have landed. A
follow-up production-auth slice added email/password signup/signin bearer sessions
and authenticated caregiver invite/revoke endpoints. Full multi-tenant account
administration remains **out of scope here** (see §8).

**Done when:**

- On a fresh machine the app captures **nothing** until the user reads and accepts the
  consent screen; declining leaves the pipeline stopped.
- The user can invite a caregiver by email; the caregiver receives a real styled email with
  a magic link; opening it shows a read-only, plain-language dashboard; the user can revoke
  access and the same link then stops working.

## 2. Locked decisions

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Who authenticates | **User: no login. Caregiver: the magic-link token IS the auth.** | Passive single-device app; the monitored person never logs in. "First-time setup" = a local consent gate, not an account. The caregiver's only credential is an unguessable link. |
| 2 | Consent storage | **Local JSON in Electron `userData` (`consent-state.json`), never uploaded** | Consent-to-capture is a device decision; it gates the local pipeline. Mirrors the `dayStore` pattern (decision reuse). Caregiver-notification consent stays separate in the existing `caregiver_mappings.consent` column. |
| 3 | Capture gating point | **Capture + upload + self-status poll do not start at `app.whenReady` unless consent is present; a consent-grant IPC starts them** | Today `registerLiveStatsIpc` starts the global hook immediately — a covert-capture violation. Extract a `startCapturePipeline()` started only after consent. |
| 4 | Consent copy | **The five DATA_GOVERNANCE "must understand" points, verbatim in intent** | passive on device; raw text/events stay local; only anonymous numbers upload; a caregiver may get high-confidence alerts; you can see/manage/revoke that. Plain language, non-diagnostic. |
| 5 | Caregiver dashboard surface | **Server-rendered HTML from FastAPI at `/caregiver/{token}`** | No web app exists; this is the fastest real magic-link that opens in any browser. Reuses Jinja (already a dep) + the `self-status` data + stored daily vectors. The web-app lift stays a roadmap item. |
| 6 | Magic-link token model | **Opaque 256-bit URL-safe token; store only its SHA-256 hash; compare in constant time** | The raw token lives only in the email/URL. A leaked DB never yields a working link. |
| 7 | Access token store | **New `caregiver_access_tokens` table via raw psycopg + `CREATE TABLE IF NOT EXISTS`** | Matches the existing `caregiver_mappings` / alert-dedup persistence style (not the SQLAlchemy path). In-memory variant for local/tests behind the same Protocol, mirroring `CaregiverDirectory`. |
| 8 | Revoke semantics | **Soft-revoke: set `revoked_at`; verification rejects revoked or expired tokens** | Keeps an auditable trail (trust story) instead of hard-deleting; supports "who could see this and when." |
| 9 | Invite trigger for the hackathon | **Demo-gated `POST /v1/demo/invite-caregiver` reusing the email provider seam** | Production onboarding needs real user auth (out of scope). Keep the invite write-path behind `DEMO_MODE` like the other demo routes; the token/verify/revoke/dashboard machinery it exercises is production-shaped. |
| 10 | Dashboard content | **Plain-language tier + overall-steadiness trend from stored vectors; no raw stats, no diagnosis** | Enforces the same invariants as the Tier 2 email (banned words, plain labels). Caregiver copy is third-person. |
| 11 | Link lifetime | **Token valid until revoked, with a configurable expiry (default 30 days)** | Bounds exposure without breaking a demo. Expiry checked at verification. |

Follow-up change, 2026-07-07: decision 1 remains true for the local consent gate, but
production caregiver management now has a basic user account surface:
`POST /v1/auth/signup`, `/signin`, `/login`, `/signout`, `/me`, plus authenticated
`POST /v1/caregivers/invite` and `/revoke`. The caregiver magic link is still the
caregiver's credential.

## 3. Data flows

### 3a. First-run consent gate (desktop)

```text
app.whenReady
  read consent-state.json (userData)
     │
     ├─ granted ──► startCapturePipeline()  (liveStats hook + periodic flush + self-status poll)
     │                                            └─ renderer shows dashboard
     └─ absent  ──► pipeline STAYS OFF
                     renderer shows consent screen
                        user accepts ──IPC──► persist consent + startCapturePipeline()
                        user declines ──────► pipeline stays off; quiet "not monitoring" state
```

**Invariant enforced in code:** the global input hook is never registered before a
persisted grant exists. No capture, no upload, no self-status poll pre-consent.

### 3b. Caregiver invite → magic-link → revoke (API)

```text
user invites caregiver (demo-gated)
   POST /v1/demo/invite-caregiver {user_id, caregiver_email, display_name}
      │  mint token (256-bit), store SHA-256(token) + user_id + expiry
      │  upsert caregiver_mappings (consent=true)
      ▼
   email provider ──► caregiver inbox: styled invite w/ https://.../caregiver/<token>
      ▼
caregiver opens link
   GET /caregiver/{token}
      │  hash+lookup, reject if unknown/expired/revoked
      ▼  server-rendered HTML: plain-language tier + steadiness trend (read-only)

user revokes
   POST /v1/demo/revoke-caregiver-access {user_id}  (or token id)
      │  set revoked_at
      ▼  GET /caregiver/{token} now returns a calm "access ended" page (410)
```

## 4. Task breakdown (ordered)

### Part A — Consent gate (desktop, do first: it gates the pipeline)

- **A1 — Consent store.** `desktop/src/sync/consentStore.ts`
  - Read/write `userData/consent-state.json`: `{ status: "granted"|"declined", decidedAt }`.
  - Pure, injectable path + clock like `dayStore`; unit-tested.
- **A2 — Pipeline gating refactor.** `desktop/src/main/index.ts`
  - Extract `startCapturePipeline(deps)` = registerLiveStatsIpc + periodic flush + self-status poll (the current whenReady body).
  - On `whenReady`: always `registerDailyFeatureIpc` + open window + register consent IPC; call `startCapturePipeline` **only** if consent is `granted`.
  - `before-quit` stops whatever started.
- **A3 — Consent IPC + preload bridge.** `desktop/src/main/consentIpc.ts`, `src/shared/ipcChannels.ts`, `src/preload/index.ts`
  - Channels: `consent:get`, `consent:grant`, `consent:decline`. Grant persists then starts the pipeline and returns ok; renderer swaps views.
- **A4 — Consent screen (renderer).** `desktop/src/renderer/consent.ts`, wire in `app.ts`
  - Framework-light view rendering the five governance points; Accept / Not now buttons.
  - `renderApp` checks `consent:get`: absent → consent screen; granted → existing dashboard; declined → quiet "not monitoring, you can turn this on anytime" state.
  - Pure `renderConsentMarkup()` for testing.

### Part B — Caregiver access (API + HTML)

- **B1 — Access-token domain + store.** `app/notifications/caregiver_access.py`
  - `CaregiverAccessToken` dataclass (token_hash, user_id, created_at, expires_at, revoked_at); `CaregiverAccessStore` Protocol; `InMemoryCaregiverAccessStore`.
  - Helpers: `mint_token()` (secrets.token_urlsafe), `hash_token()` (sha256), constant-time verify → returns active mapping or None.
- **B2 — Postgres store.** `app/db/caregiver_access.py`
  - `caregiver_access_tokens` table via `CREATE TABLE IF NOT EXISTS`; `create/get_active/revoke_for_user`. `get_caregiver_access_store(settings)` factory (Postgres when `database_url`, else in-memory), mirroring `get_caregiver_directory`.
- **B3 — Invite email.** `app/notifications/invite.py` + `api/emails/src/` MJML → compiled `templates/caregiver_invite.html`
  - `render_caregiver_invite(display_name, magic_link_url)` → (subject, html); `send_caregiver_invite(...)` reusing the provider seam and the never-log-address rule. Banned-word check applies.
- **B4 — Caregiver dashboard route.** `app/routes/caregiver.py` → `GET /caregiver/{token}`
  - Verify token; on success render `caregiver_dashboard.html` (Jinja): third-person plain-language tier + overall-steadiness trend from stored vectors (reuse `list_daily_feature_vectors` + `DriftDetector`, same as self-status). No raw stats. `404` unknown, `410` revoked/expired — both calm HTML.
- **B5 — Demo invite/revoke routes.** `app/routes/demo.py`
  - `POST /v1/demo/invite-caregiver` (mint + upsert mapping consent + send email; return the link for local demo). `POST /v1/demo/revoke-caregiver-access` (soft-revoke). Both behind `_require_demo_enabled`.
- **B6 — Register routes** in `app/main.py` (caregiver HTML router always on; demo router already registered).

### Part C — Weekly digest (API demo trigger)

- **C1 — Digest renderer + sender.** `app/notifications/digest.py`,
  `app/notifications/templates/weekly_digest.html`
  - Sends the monitored person a calm weekly check-in via the configured email provider.
  - Includes monitoring-on and caregiver-sharing reminder; no raw metrics or detailed trend data in email.
- **C2 — Demo endpoint.** `app/routes/demo.py`
  - `POST /v1/demo/send-weekly-digest` schedules the digest through FastAPI background tasks.
  - Demo-gated behind `DEMO_MODE=true` and `FEATURE_DEMO_DRIFT=true`.

## 5. Doc updates required

- **`docs/API.md`** — add `GET /caregiver/{token}`, `POST /v1/demo/invite-caregiver`,
  `POST /v1/demo/revoke-caregiver-access`; note token = hashed-at-rest, soft-revoke, expiry.
- **`docs/DATA_GOVERNANCE.md`** — record consent-to-capture local state, the caregiver
  access-token model (hash at rest, revoke/expiry), and that the token is the caregiver's credential.
- **`docs/SCHEMAS.md`** — `caregiver_access_tokens` shape; note the read-only caregiver
  dashboard exposes only plain-language derived state.
- **`docs/CONFIGURATION.md`** — add caregiver base-URL + token-expiry settings (e.g.
  `CAREGIVER_BASE_URL`, `CAREGIVER_TOKEN_TTL_DAYS`).
- **`CLAUDE.md` / `desktop/CLAUDE.md` / `api/CLAUDE.md`** — new endpoints, consent path, runtime paths.

## 6. Testing plan

**Desktop (vitest):**
- Consent store round-trips; absent file → undecided.
- `renderApp` shows consent screen when undecided, dashboard when granted, quiet state when declined (pure render fns + a bridge stub).
- Gating: pipeline start is **not** invoked without a grant; grant IPC starts it exactly once.

**API (pytest — `api`, `notifications`, `privacy`, `security`):**
- `security`: unknown / expired / revoked token → no dashboard (404/410), constant-time compare, no token in logs.
- `api`: valid token renders a dashboard with plain-language tier; **no** raw stat names or banned words in the HTML (`privacy`).
- `notifications`: invite send goes through the provider seam; caregiver address never logged.
- `api`: invite then revoke — link works, then 410; demo routes 404 when `DEMO_MODE` off.
- Token store: mint→hash→verify; revoke_for_user disables all of a user's tokens.

Run `bash ./scripts/check.sh --skip-install` for the cross-cutting gate before finishing.

## 7. Risks & mitigations

- **Covert-capture regression** — the whole point. Mitigation: a test asserts `startCapturePipeline` is not called without a grant; keep the hook registration inside that function only.
- **Token leakage** — mitigation: hash at rest, constant-time compare, never log the raw token or caregiver email, expiry + revoke.
- **HTML injection in the dashboard** — mitigation: Jinja autoescape (already on) + only derived numeric/label data reaches the template; no user free-text.
- **Scope creep into real multi-user auth / a web app** — explicitly out (§8); invite stays demo-gated so we don't ship an unauthenticated production consent-write path.
- **Magic link over plaintext in local demo** — acceptable locally (Mailpit); production requires HTTPS (already a governance requirement).

## 8. Explicitly OUT of scope for this plan

- Full production multi-tenant account administration beyond the basic signup/signin session
  and authenticated caregiver invite/revoke endpoints.
- Production scheduler/orchestration for weekly digest cadence; M5 exposes a manual demo trigger.
- A standalone web frontend or lifting the Electron renderer to the browser (roadmap).
- Detection-results persistence / the full `DashboardSummary` contract (M4) — the caregiver page recomputes from stored vectors like `self-status`.
- Retention/deletion policy beyond soft-revoke.

## 9. Roadmap items logged during planning

- **Web caregiver app:** replace server-rendered HTML with a real frontend against the same JSON, when M4's dashboard contract lands.
- **Production invite/consent onboarding depth:** harden the new basic auth route with
  password reset, email verification, rate limiting, and account/device binding.
- **Token hygiene:** rotation, one-time first-use binding, per-caregiver scoping if multiple caregivers per user arrive.
- **Consent versioning:** re-prompt when the captured-data scope materially changes.
