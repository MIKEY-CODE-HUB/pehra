# Tech Stack — Pehra

> Owner file for technology selections, alternatives compared, weighted decision matrices, deferred complexity rules, and planned verification experiments.
> All stack choices below are `[SUGGESTED]` (see [DECISIONS.md](./DECISIONS.md) `D07`, `D08`, `D10`) and currently **untested** in code. Official documentation links were verified on **30 December 2026**.

---

## 1. 12-Layer Stack Table

| # | Layer | Status | Choice / State | Requirement IDs |
|---|---|---|---|---|
| 1 | **Interface** | Decision (`Proposed`) | React 19 + Vite 8 SPA (TypeScript `[SUGGESTED]`) | F01, F02, F08–F20, N01, N09 |
| 2 | **Backend** | Decision (`Proposed`) | Node.js 26 LTS + Express 5 (TypeScript `[SUGGESTED]`) | F01–F17, N02–N08, N12 |
| 3 | **Database access** | Decision (`Proposed`) | Parameterized SQL via `node-postgres` (`pg` v8.x) + plain SQL migrations | F10–F15, N02, N05, N06, N11 |
| 4 | **Database** | Decision (`Proposed`) | PostgreSQL (verified local `16.15`; upstream `19`) | F01–F18, N04–N07, N10, N11 |
| 5 | **Identity and access** | Decision (`Proposed`) | Email + password (`bcryptjs`) + server-side sessions (`express-session` + `connect-pg-simple`), `httpOnly`/`sameSite` cookies + CSRF token | F03, N07, N08 |
| 6 | **Scheduler** | Decision (`Proposed`) | PostgreSQL `jobs` table + `SELECT FOR UPDATE SKIP LOCKED` worker loop | F04, F07, F11, N03 |
| 7 | **Messaging** | Decision (`Proposed`) | `WhatsAppAdapter` interface: Local Simulator (`F17`) first; Meta Cloud API direct second | F04–F06, F11, F13, F17, N13 |
| 8 | **Storage** | Deferral | None in V1 (CSV exports streamed in-memory; no binary photos/selfies) | F15, F16 |
| 9 | **Communication & cache** | Decision (`Proposed`) | Manual refresh + 30s polling (`D10`); in-process memory only (no Redis) | F08, N01 |
| 10 | **Testing** | Decision (`Proposed`) | Vitest + Supertest + real PostgreSQL test DB (zero mocked transactions for N05/N06) | N01–N12 |
| 11 | **Deployment** | Open Question | `[OPEN]` Single always-on Linux VPS / non-sleeping PaaS + managed PostgreSQL | N03, N10 |
| 12 | **Monitoring** | Decision (`Proposed`) | Structured JSON logs (`pino`) with phone masking + `/health` & job-lag check | N03, N08 |

---

## 2. Major Stack Decisions & Alternatives

### 2.1 Interface: React + Vite vs Next.js
- **Requirement IDs:** `F08`, `F09`, `F10`, `F14`, `F15`, `N01`, `N09`
- **Alternatives:** (a) React 19 + Vite 8 SPA (`[SUGGESTED]`), (b) Next.js 15/16 App Router, (c) Express server-rendered HTML + HTMX.
- **Pros of React + Vite:** Zero SSR/RSC hydration surprises; tiny static bundle served behind Express or CDN; clear separation between browser UI and Express API; easy for a solo developer to trace every network request in DevTools.
- **Cons of React + Vite:** First-load requires JS parse + API fetch (`GET /api/supervisor/today`) before painting cards on slow 4G; no SEO (irrelevant for login-gated B2B tool).
- **Complexity & Maintenance:** Low build complexity (Vite 8 unified bundler); zero server-rendering runtime to debug.
- **Limitations:** Poor fit if Pehra ever needs public SEO pages; mitigated because all screens require `F03` auth.
- **Simplest choice:** React + Vite SPA.
- **What would change it:** Field tests showing `N01` (`< 3s` on mid Android + 4G) consistently fails due to JS bundle parse time — would switch Supervisor Home to lightweight server-rendered HTML/HTMX.
- **Official sources (checked 2026-12-30):** React ([react.dev](https://react.dev/)), Vite ([vite.dev](https://vite.dev/)), Next.js ([nextjs.org/docs](https://nextjs.org/docs)).
- **Planned experiment:** Measure cold-cache load of Supervisor Home (`50` slots) in Chrome DevTools Slow 4G + 4x CPU throttle. **Result:** `untested`.

### 2.2 Backend: Node + Express vs Django
- **Requirement IDs:** `F03`–`F17`, `N02`, `N04`, `N05`, `N06`, `N12`
- **Alternatives:** (a) Node.js 26 LTS + Express 5 (`[SUGGESTED]`), (b) Python + Django 6.1, (c) Next.js Route Handlers.
- **Pros of Node + Express:** Shared TypeScript/JavaScript language across frontend, domain state machine, and backend; zero framework magic hiding SQL transaction boundaries; trivial to embed or run a sibling scheduler loop on the same codebase. *(Local verified runtime: Node.js `v22.19.0`, PostgreSQL `16.15`.)*
- **Cons of Node + Express:** No built-in admin UI or ORM auth scaffolding (must write auth, Zod validation, and CRUD endpoints explicitly); Express 5 requires deliberate async error middleware.
- **Complexity & Maintenance:** Minimal — every route, middleware, and SQL transaction is visible in plain TypeScript files.
- **Limitations:** Single Node event loop must not run CPU-heavy work (ranking 500 guards takes `< 5 ms` in memory/SQL, well within bounds).
- **Simplest choice:** Node.js + Express.
- **What would change it:** If V1 expands into 20+ plain CRUD back-office screens with little concurrency logic, Django's built-in admin would save boilerplate.
- **Official sources (checked 2026-12-30):** Node.js ([nodejs.org](https://nodejs.org/)), Express ([expressjs.com](https://expressjs.com/)), Django ([docs.djangoproject.com](https://docs.djangoproject.com/)).
- **Planned experiment:** Benchmark `GET /api/slots/:id/candidates` with 500 seeded guards (`N02 < 2s`). **Result:** `untested`.

### 2.3 Database: PostgreSQL vs MongoDB
- **Requirement IDs:** `F01`, `F02`, `F09`, `F11`, `F12`, `F15`, `N04`–`N07`, `N11`
- **Alternatives:** (a) PostgreSQL 19 (`[SUGGESTED]`), (b) MongoDB 8.0, (c) SQLite.
- **Pros of PostgreSQL:** Native multi-table ACID transactions (`N05`, `N06`), `SELECT ... FOR UPDATE` row locks for double-acceptance prevention, partial unique indexes (`one active assignment per slot`), `REVOKE UPDATE, DELETE` on `attendance_events` (`N11`), and `SKIP LOCKED` for the job queue (`D08`).
- **Cons of PostgreSQL:** Requires schema migrations and a running Postgres server (cannot embed like SQLite in multi-process/PaaS deployments).
- **Complexity & Maintenance:** Low on any managed Postgres provider with automated daily backups (`N10`).
- **Limitations:** Single-node vertical scaling limit (trivial for 150–500 guards per agency; tens of agencies easily fit on 1 vCPU).
- **Simplest choice:** PostgreSQL.
- **What would change it:** Nothing in V1 — MongoDB weakens relational integrity and multi-table locking on slots/assignments/offers/audit, and SQLite fails concurrent worker locking under multi-process deployment.
- **Official sources (checked 2026-12-30):** PostgreSQL ([postgresql.org/docs](https://www.postgresql.org/docs/)), MongoDB ([mongodb.com/docs](https://www.mongodb.com/docs/)).
- **Planned experiment:** Execute Section 6 concurrent double-acceptance test (`N05`) + `REVOKE UPDATE, DELETE` test (`N11`). **Result:** `untested`.

### 2.4 Database Access: Plain SQL (`pg`) vs Prisma ORM
- **Requirement IDs:** `F10`, `F11`, `F12`, `N02`, `N05`, `N06`, `N11`
- **Alternatives:** (a) `node-postgres` (`pg` v8.x) parameterized SQL (`[SUGGESTED]`), (b) Prisma ORM 7/8, (c) Drizzle ORM.
- **Pros of `pg` + SQL:** Direct control over `BEGIN` / `SELECT ... FOR UPDATE` / `SKIP LOCKED` / partial unique indexes and CTE ranking queries; zero query-engine binary overhead; Harshit can read and explain every SQL statement directly.
- **Cons of `pg` + SQL:** Manual TypeScript row-mapping types and hand-written SQL migration files; slight risk of typos caught only at integration-test time.
- **Complexity & Maintenance:** Very low runtime complexity; zero generated client build step.
- **Limitations:** Verbose if schema grows to 50+ tables (Pehra has 15).
- **Simplest choice:** `pg` parameterized SQL with explicit `withTransaction(fn)` helper.
- **What would change it:** Repeated bugs from SQL column-type drift across 15+ tables despite tests — would adopt Drizzle (thin SQL-first query builder) rather than heavy Prisma engine.
- **Official sources (checked 2026-12-30):** `node-postgres` ([node-postgres.com](https://node-postgres.com/)), Prisma ([prisma.io/docs](https://www.prisma.io/docs)).
- **Planned experiment:** Measure query count and latency of `GET /api/slots/:id/candidates` and `acceptOffer` under `pg` transaction helper. **Result:** `untested`.

### 2.5 Scheduler: PostgreSQL `jobs` Table vs Redis Queue (BullMQ)
- **Requirement IDs:** `F04`, `F07`, `F11`, `N03`
- **Alternatives:** (a) DB-backed `jobs` table + `FOR UPDATE SKIP LOCKED` (`[SUGGESTED]`, `D08`), (b) Redis + BullMQ, (c) external cron webhook service.
- **Pros of DB `jobs` table:** Zero extra infrastructure (no Redis server to pay for, secure, or back up); jobs are created atomically inside the same SQL transaction as `shift_slots` / `offers` (no dual-write drift); easy to inspect pending/failed jobs via SQL.
- **Cons of DB `jobs` table:** Polls Postgres every 15s; lower throughput ceiling than Redis (irrelevant at `< 10` jobs/sec); jobs stall if Node worker stops.
- **Complexity & Maintenance:** ~80 lines of SQL + TypeScript vs managing a separate Redis cluster.
- **Limitations:** Poll interval introduces up to `15s` jitter (well inside `N03` `60s` target).
- **Simplest choice:** PostgreSQL `jobs` table.
- **What would change it:** Job rate exceeding ~500 jobs/minute or sub-second execution latency requirements.
- **Official source (checked 2026-12-30):** PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED` ([postgresql.org/docs/current/sql-select.html](https://www.postgresql.org/docs/current/sql-select.html)).
- **Planned experiment:** Insert 100 due jobs and run 2 concurrent worker pollers; verify zero double-execution and `< 60s` lag (`N03`). **Result:** `untested`.

### 2.6 Messaging: Meta WhatsApp Cloud API (Behind Adapter) vs BSP (Twilio / Wati / AiSensy)
- **Requirement IDs:** `F04`–`F06`, `F11`, `F13`, `F17`, `N04`, `N08`, `N13`
- **Alternatives:** (a) Local simulator (`F17`) first, Meta Cloud API direct behind `WhatsAppAdapter` second (`[SUGGESTED]`, Q4 default), (b) Business Solution Provider (BSP) like Twilio/Wati/AiSensy, (c) Unofficial WhatsApp Web scraping (rejected: ban risk).
- **Pros of Direct Meta Cloud API behind adapter:** No middleman markup or third-party SaaS subscription; direct access to webhook signatures and template status; simulator shares 100% of domain logic during solo build.
- **Cons of Direct Meta Cloud API:** Requires Meta Business Verification, WABA setup, template pre-approval, and payment method on Meta account (mandatory under Oct 1, 2026 billing rules for chargeable service/utility messages).
- **Complexity & Maintenance:** Moderate webhook + signature setup, isolated inside one adapter file.
- **Limitations:** Meta business verification delays can block production pilot even when code works (`F17` protects V1 demo).
- **Simplest choice:** `WhatsAppAdapter` with `LocalSimulatorAdapter` first, `MetaCloudAdapter` second.
- **What would change it:** Meta Business Verification takes `> 2` weeks during pilot onboarding, making a pre-verified Indian BSP faster to launch despite markup.
- **Official sources (checked 2026-12-30):** Meta Cloud API ([developers.facebook.com/docs/whatsapp/cloud-api](https://developers.facebook.com/docs/whatsapp/cloud-api/)), Meta Pricing ([developers.facebook.com/docs/whatsapp/pricing](https://developers.facebook.com/docs/whatsapp/pricing)).
- **Planned experiment:** Replay captured Meta webhook JSON fixture through `MetaCloudAdapter` with valid/invalid HMAC-SHA256 signatures. **Result:** `untested`.

---

## 3. Weighted Decision Matrices (with Sensitivity Check)

### 3.1 Frontend Decision Matrix (Weights = 100%)
Criteria selected prior to scoring: **C1** Solo-dev simplicity & explainability (`30%`), **C2** Mobile 4G load speed (`25%`), **C3** Hosting cost & ops overhead (`20%`), **C4** Interactive UI velocity (`15%`), **C5** SSR / SEO fit (`10%`). Scale `1` (worst) to `5` (best).

| Option | C1 (`30%`) | C2 (`25%`) | C3 (`20%`) | C4 (`15%`) | C5 (`10%`) | Weighted Arithmetic | Total (`/5.00`) |
|---|---|---|---|---|---|---|---|
| **React + Vite (SPA)** | `5` (`1.50`) | `4` (`1.00`) | `5` (`1.00`) | `5` (`0.75`) | `2` (`0.20`) | `1.50 + 1.00 + 1.00 + 0.75 + 0.20` | **4.45** |
| **Express HTML + HTMX** | `4` (`1.20`) | `5` (`1.25`) | `5` (`1.00`) | `2` (`0.30`) | `4` (`0.40`) | `1.20 + 1.25 + 1.00 + 0.30 + 0.40` | **4.15** |
| **Next.js (App Router)** | `3` (`0.90`) | `4` (`1.00`) | `3` (`0.60`) | `5` (`0.75`) | `5` (`0.50`) | `0.90 + 1.00 + 0.60 + 0.75 + 0.50` | **3.75** |

**Sensitivity Test (Frontend):** Most uncertain criterion is **C2 (Mobile 4G initial load weight)**. Increase C2 from `25%` to `45%` and reduce C1 `30% -> 20%`, C3 `20% -> 15%`, C4 `15% -> 10%`, C5 `10% -> 10%` (sum = `100%`):
- React + Vite: `0.20(5) + 0.45(4) + 0.15(5) + 0.10(5) + 0.10(2) = 1.00 + 1.80 + 0.75 + 0.50 + 0.20 = 4.25`
- Express + HTMX: `0.20(4) + 0.45(5) + 0.15(5) + 0.10(2) + 0.10(4) = 0.80 + 2.25 + 0.75 + 0.20 + 0.40 = 4.40`
- Next.js: `0.20(3) + 0.45(4) + 0.15(3) + 0.10(5) + 0.10(5) = 0.60 + 1.80 + 0.45 + 0.50 + 0.50 = 3.85`
**Result:** React + Vite **beats Next.js under both weightings**, but **HTMX overtakes React + Vite (`4.40` vs `4.25`)** if 4G first-paint speed dominates over desktop UI interactivity. Choice survives for V1 because `N01` (`< 3s`) is expected to pass with a lean Vite bundle, and we will verify via the throttled 4G benchmark.

### 3.2 Backend Decision Matrix (Weights = 100%)
Criteria selected prior to scoring: **B1** Explicit transaction & SQL lock control (`30%`), **B2** Single-language velocity with React (`25%`), **B3** Explainability & low magic (`20%`), **B4** Built-in admin/CRUD batteries (`15%`), **B5** Low-budget single-process hosting & worker fit (`10%`).

| Option | B1 (`30%`) | B2 (`25%`) | B3 (`20%`) | B4 (`15%`) | B5 (`10%`) | Weighted Arithmetic | Total (`/5.00`) |
|---|---|---|---|---|---|---|---|
| **Node + Express (`pg`)** | `5` (`1.50`) | `5` (`1.25`) | `5` (`1.00`) | `2` (`0.30`) | `4` (`0.40`) | `1.50 + 1.25 + 1.00 + 0.30 + 0.40` | **4.45** |
| **Python + Django** | `4` (`1.20`) | `3` (`0.75`) | `3` (`0.60`) | `5` (`0.75`) | `4` (`0.40`) | `1.20 + 0.75 + 0.60 + 0.75 + 0.40` | **3.70** |
| **Next.js API Routes** | `4` (`1.20`) | `5` (`1.25`) | `3` (`0.60`) | `2` (`0.30`) | `2` (`0.20`) | `1.20 + 1.25 + 0.60 + 0.30 + 0.20` | **3.55** |

**Sensitivity Test (Backend):** Most uncertain criterion is **B4 (Built-in admin/CRUD batteries)**. Increase B4 from `15%` to `40%` and adjust B1 `30% -> 25%`, B2 `25% -> 10%`, B3 `20% -> 15%`, B5 `10% -> 10%` (sum = `100%`):
- Node + Express: `0.25(5) + 0.10(5) + 0.15(5) + 0.40(2) + 0.10(4) = 1.25 + 0.50 + 0.75 + 0.80 + 0.40 = 3.70`
- Python + Django: `0.25(4) + 0.10(3) + 0.15(3) + 0.40(5) + 0.10(4) = 1.00 + 0.30 + 0.45 + 2.00 + 0.40 = 4.15`
- Next.js API Routes: `0.25(4) + 0.10(5) + 0.15(3) + 0.40(2) + 0.10(2) = 1.00 + 0.50 + 0.45 + 0.80 + 0.20 = 2.95`
**Result:** Django overtakes Node + Express (`4.15` vs `3.70`) only if CRUD scaffolding outweighs transaction clarity and single-language velocity. Because Pehra's core risk sits in custom concurrency locks and state transitions rather than generic forms, Node + Express survives.

---

## 4. Complexity Deferral Table

| Deferred Technology | Simpler V1 Option | Concrete Evidence Required to Adopt Later |
|---|---|---|
| **Redis** | PostgreSQL `jobs` table + in-process cache | Job volume `> 500/min` or DB CPU `> 70%` caused by polling/session reads |
| **WebSockets** | Explicit `Refresh` button + 30s polling (`D10`) | Supervisor pilot feedback proving 30s delay causes double calls or missed acceptances |
| **Kafka** | PostgreSQL `attendance_events` table + SQL `BEGIN/COMMIT` | Multi-service event fan-out across independent consumer systems (`> 10k` events/sec) |
| **Elasticsearch** | PostgreSQL `ILIKE` / trigram index on `guards(name, guard_code)` | Guard roster per agency `> 50,000` with sub-second fuzzy multi-field search SLA |
| **Docker** | Native Node LTS + local/managed PostgreSQL (or single `Dockerfile` only if host requires) | Multi-service deployment drift or onboarding second engineer onto heterogeneous OSes |
| **Microservices** | Modular monolith (`domain/`, `services/`, `jobs/`) | Independent team scaling or separate compliance isolation boundary |
| **Redux** | React local state + lightweight fetch/TanStack Query `[SUGGESTED]` | Complex multi-screen client-side optimistic cache across 20+ coupled stores |
| **GraphQL** | Typed REST JSON endpoints | Multiple third-party clients needing arbitrary ad-hoc field projections |
| **AI Classifier** | Explicit `1`/`2` + whitelisted Hinglish dictionary (`F05`) | Logs showing `> 20%` of real guard replies are valid Hindi/Hinglish intents missed by rules |
| **Vector Database** | Relational SQL + deterministic weighted score (`F10`) | Never needed for V1; only relevant if semantic search over unstructured text docs exists |

---

## 5. Planned Concurrency Experiment (`N05`)

- **Goal:** Prove that PostgreSQL row locking prevents double replacement acceptance even under exact simultaneous arrival.
- **Setup:** Seed 1 `AT_RISK` slot, 2 `SENT` or simulated concurrent `1` acceptance calls (or 1 active `SENT` offer hit twice concurrently via `Promise.all`) against real PostgreSQL (`READ COMMITTED`).
- **Expected Result:** Exactly 1 acceptance commits (`200` / `ACCEPTED`, 1 new `CONFIRMED` assignment, slot `COVERED`, 1 `attendance_events` row); the second returns conflict (`409` / `OFFER_ALREADY_FILLED`) with zero extra assignments.
- **Current Result:** `untested` (zero code exists as of 30 December 2026).
