# Architecture — Pehra

> Owner file for system topology, module boundaries, operational lifecycle, state machine, replacement engine, UI screen states, end-to-end traces, PostgreSQL data model, API contracts, and architectural risks.
> For requirements, personas, and edge-case test mappings see [REQUIREMENTS.md](./REQUIREMENTS.md). For stack selection rationale see [TECH_STACK.md](./TECH_STACK.md). For coding and transaction rules see [BEST_PRACTICES.md](./BEST_PRACTICES.md).

---

## 1. System Topology & Connection Permissions

Pehra uses a single deployable Node.js backend (API + in-process/worker DB job runner) backed by PostgreSQL `[SUGGESTED]` behind an explicit `WhatsAppAdapter` interface.

```mermaid
flowchart LR
    Sup["Supervisor / Owner Browser (React + Vite)"] -->|"HTTPS JSON + Session Cookie (httpOnly, sameSite) + X-CSRF-Token + X-Request-Id"| Api["Node + Express API (RBAC + Tenant Scope)"]
    Guard["Guard Phone (WhatsApp)"] -->|"Webhook HTTPS + X-Hub-Signature-256"| Wa["WhatsApp Cloud API / Dev Simulator"]
    Wa <-->|"WhatsAppAdapter Interface (Messages + Status)"| Api
    Api -->|"Parameterized SQL + Transactions (App DB Role: NO UPDATE/DELETE on audit)"| Db["PostgreSQL 19"]
    Sched["Scheduler Worker (Polls jobs table every 15s)"] -->|"SELECT FOR UPDATE SKIP LOCKED + Transactions"| Db
    Sched -->|"Outbound Templates via WhatsAppAdapter"| Wa
```

### Connection Boundaries & Permissions
1. **Browser → Express API:** Authenticated HTTPS via server-side PostgreSQL session cookie (`express-session` + `connect-pg-simple`, `httpOnly`, `sameSite=lax`) plus CSRF token (`X-CSRF-Token`) on state-changing requests. Unauthenticated requests fail with `401`. Every query binds `agency_id = req.user.agency_id`; `SUPERVISOR` routes additionally bind `site_id IN (supervisor_sites)`. Mutating requests carry `X-Request-Id` (`UUID`) for retry idempotency.
2. **Meta WhatsApp / Dev Simulator → Express Webhook:** Unauthenticated by user session, strictly verified by `X-Hub-Signature-256` HMAC using `WHATSAPP_APP_SECRET` (`401` on mismatch). Simulator routes exist only when `NODE_ENV !== 'production'` and `ENABLE_WA_SIMULATOR === 'true'`.
3. **Express API & Scheduler → PostgreSQL:** Connects as application DB role (`pehra_app`) with `SELECT, INSERT, UPDATE` on operational tables, and **`SELECT, INSERT` ONLY** on `attendance_events` (`REVOKE UPDATE, DELETE`).
4. **Express API / Scheduler → WhatsApp Adapter:** Outbound calls use `WHATSAPP_ACCESS_TOKEN` from environment variables only; phone numbers are masked before logging.

---

## 2. Module Boundaries & Implementation Status

**Built in Phases 1–3 (`server/` + `client/`):**
```text
server/
├── migrations/      # 001_foundation.sql, 002_sites_guards.sql, 003_shifts_attendance.sql
├── src/
│   ├── auth/        # rate-limit.js (in-memory login attempt limiter)
│   ├── config/      # env.js (.env loader + runtime config)
│   ├── db/          # pool.js (pg Pool + withTransaction), migrate.js, seed.js
│   ├── domain/      # state-machine.js (pure transition table; zero DB/HTTP imports)
│   ├── http/        # middleware.js (auth/RBAC/CSRF), validate.js (Zod/IST/phone), routes/
│   └── services/    # attendance.js (atomic Mark Present + audit snapshot replay)
└── tests/           # health.test.js, sites-guards.test.js, supervisor-today.test.js

client/
├── src/pages/       # LoginPage.jsx, SitesPage.jsx, GuardsPage.jsx, SupervisorTodayPage.jsx
└── tests/           # smoke.test.jsx
```

**Planned / Not Yet Built:** `adapters/` (WhatsApp Cloud API & Simulator), `jobs/` (scheduler worker), replacement ranking engine (`F10`–`F11`), roster CSV (`F02`), check-out & exceptions (`F13`–`F14`), month lock & reconciliation (`F15`–`F16`).

---

## 3. Operational Lifecycle (Section 2.3)

1. **Setup once:** Owner creates sites, guards, site eligibility, armed licences, client bans, supervisor-site mappings, and rosters (`F01`, `F02`).
2. **First prompt (`T-120` default, configurable per site `[SUGGESTED, Q1]`):** Scheduler sends `SHIFT_PROMPT`; assignment moves `SCHEDULED → PROMPTED`.
3. **Reminder (`T-30` `[SUGGESTED, Q1]`):** If still `PROMPTED`, scheduler sends reminder `SHIFT_PROMPT`.
4. **Supervisor pending view (`T-10` `[CONFIRMED]`):** Unconfirmed `PROMPTED` assignments transition to `NO_REPLY` (`[SUGGESTED]` at `T-10` so Supervisor Home clearly separates pending/non-responders before shift start).
5. **Shift start (`T-0`):** Supervisor confirms arriving guards on site (`ON_SHIFT`).
6. **`AT_RISK` trigger (`T+15` `[CONFIRMED]`):** Any slot without an `ON_SHIFT` supervisor confirmation by `T+15` transitions to `AT_RISK` (catching both `NO_REPLY` and `YES`-but-no-show `CONFIRMED` guards).
7. **Replacement loop (`[SUGGESTED, Q2]`):** Supervisor opens ranked candidates, sends one offer at a time (`3 min` expiry). Acceptance creates a new `CONFIRMED` assignment and marks old assignment `REPLACED`, slot `COVERED` (still awaiting supervisor `ON_SHIFT` confirmation). If no candidate exists, slot becomes `UNFILLED` and Owner is alerted.
8. **End-of-shift check-out (`T_end`):** System sends `CHECKOUT_PROMPT`; guard reply records intent, supervisor verifies `CHECKED_OUT` and slot `CLOSED`.
9. **End-of-day exception review:** Supervisor/Owner resolves remaining `AT_RISK`, `NO_SHOW`, `UNFILLED`, or unverified check-outs with mandatory reasons.
10. **Month-end lock & reports:** Owner exports month reconciliation CSV, locks the month (`month_locks`), and optionally exports client SLA report (`F16`). Post-lock fixes use `adjustments` only.

---

## 4. State Machine (Section 2.5)

Keeping **Shift Slot**, **Assignment**, **Offer**, and **Verification** separate fixes the ambiguity of a single linear status `[SUGGESTED]`.

### 4.1 Entity States
- **`shift_slots.status` (the post):** `OPEN`, `COVERED`, `AT_RISK`, `UNFILLED`, `CLOSED`.
- **`assignments.status` (one guard's duty on a slot):** `SCHEDULED`, `PROMPTED`, `CONFIRMED`, `LEAVE_REPORTED`, `NO_REPLY`, `AT_RISK`, `NO_SHOW`, `ON_SHIFT`, `CHECKED_OUT`, `REPLACED`, `CANCELLED`.
- **`offers.status` (replacement outreach):** `SENT`, `ACCEPTED`, `DECLINED`, `EXPIRED`, `SUPERSEDED`.
- **`assignments.verification` (audit quality flag):** `UNVERIFIED`, `VERIFIED`, `DISPUTED`.

### 4.2 Authoritative Transition Table
**Hard rule:** Any `(Entity, From, Event)` pair not explicitly listed below is **rejected** (`409` / state error). **Only an authorised `SUPERVISOR` or `OWNER` action sets `ON_SHIFT`.**

| Entity | From | Event | Actor | Guard Condition | To |
|---|---|---|---|---|---|
| Assignment | `SCHEDULED` | `SEND_PROMPT` | Scheduler | `now >= prompt_at`, slot not `CLOSED` | `PROMPTED` |
| Assignment | `SCHEDULED` | `SUPERVISOR_MARK_PRESENT` | `SUPERVISOR` / `OWNER` | Assigned site, month unlocked (default reason recorded if omitted) | `ON_SHIFT` (`VERIFIED`) |
| Assignment | `PROMPTED` | `GUARD_YES` | Guard (Webhook) | Valid `1`/YES intent before replacement | `CONFIRMED` |
| Assignment | `PROMPTED` | `GUARD_LEAVE` | Guard (Webhook) | Valid `2`/LEAVE intent | `LEAVE_REPORTED` |
| Assignment | `CONFIRMED` | `GUARD_LEAVE` | Guard (Webhook) | Guard cancels before `ON_SHIFT` | `LEAVE_REPORTED` |
| Assignment | `PROMPTED` | `MARK_NO_REPLY` | Scheduler (`T-10`) | No reply by `T-10` | `NO_REPLY` |
| Assignment | `PROMPTED`, `CONFIRMED`, `NO_REPLY` | `MARK_AT_RISK` | Scheduler (`T+15`) | Not `ON_SHIFT` by `T+15` | `AT_RISK` |
| Assignment | `PROMPTED`, `CONFIRMED`, `NO_REPLY`, `AT_RISK` | `SUPERVISOR_MARK_PRESENT` | `SUPERVISOR` / `OWNER` | Assigned site, month unlocked | `ON_SHIFT` (`VERIFIED`) |
| Assignment | `PROMPTED`, `CONFIRMED`, `NO_REPLY`, `AT_RISK`, `LEAVE_REPORTED` | `SUPERVISOR_MARK_NO_SHOW` | `SUPERVISOR` / `OWNER` | Assigned site, month unlocked, reason given | `NO_SHOW` |
| Assignment | `LEAVE_REPORTED`, `NO_REPLY`, `AT_RISK`, `NO_SHOW`, `CONFIRMED` | `REPLACEMENT_ACCEPTED` | System (Offer Accept) | Slot locked, new assignment created (`CONFIRMED`) | `REPLACED` |
| Assignment | `SCHEDULED`, `PROMPTED`, `CONFIRMED`, `NO_REPLY`, `AT_RISK` | `OWNER_CANCEL` | `OWNER` | Month unlocked, reason given | `CANCELLED` |
| Assignment | `ON_SHIFT` | `SUPERVISOR_CHECKOUT` | `SUPERVISOR` / `OWNER` | Assigned site, month unlocked | `CHECKED_OUT` (`VERIFIED`) |
| Shift Slot | `OPEN` | `GUARD_LEAVE` / `MARK_AT_RISK` / `NO_SHOW` | System / `SUPERVISOR` | Active assignment leaves or hits `T+15` | `AT_RISK` |
| Shift Slot | `OPEN`, `AT_RISK`, `UNFILLED` | `REPLACEMENT_ACCEPTED` | System (Offer Accept) | New replacement assignment created | `COVERED` |
| Shift Slot | `OPEN`, `AT_RISK` | `SUPERVISOR_MARK_PRESENT` | `SUPERVISOR` / `OWNER` | Active assignment enters `ON_SHIFT` | `COVERED` |
| Shift Slot | `AT_RISK` | `MARK_UNFILLED` | `SUPERVISOR` / `OWNER` | No eligible/accepted replacement | `UNFILLED` |
| Shift Slot | `OPEN`, `COVERED`, `AT_RISK`, `UNFILLED` | `CLOSE_SLOT` | `SUPERVISOR` / `OWNER` | Checked out or day exception resolved | `CLOSED` |
| Offer | `SENT` | `GUARD_ACCEPT` | Guard (Webhook) | `now <= expires_at`, slot not `CLOSED`/already replaced | `ACCEPTED` |
| Offer | `SENT` | `GUARD_DECLINE` | Guard (Webhook) | Valid `2`/NO intent before expiry | `DECLINED` |
| Offer | `SENT` | `EXPIRE_OFFER` | Scheduler / Webhook | `now > expires_at` | `EXPIRED` |
| Offer | `SENT` | `SUPERSEDE_OFFER` | System | Slot covered/closed by another action | `SUPERSEDED` |
| Verification | `UNVERIFIED` | `SUPERVISOR_MARK_PRESENT` / `RESOLVE_VERIFIED` | `SUPERVISOR` / `OWNER` | Assigned site, month unlocked (reason if exception) | `VERIFIED` |
| Verification | `UNVERIFIED`, `VERIFIED` | `RESOLVE_DISPUTED` | `SUPERVISOR` / `OWNER` | Assigned site, month unlocked, mandatory reason | `DISPUTED` |

### 4.3 State Machine Diagram

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED
    SCHEDULED --> PROMPTED: "SEND_PROMPT (Scheduler)"
    SCHEDULED --> ON_SHIFT: "SUPERVISOR_MARK_PRESENT (Supervisor)"
    PROMPTED --> CONFIRMED: "GUARD_YES (Guard)"
    PROMPTED --> LEAVE_REPORTED: "GUARD_LEAVE (Guard)"
    PROMPTED --> NO_REPLY: "MARK_NO_REPLY T-10 (Scheduler)"
    PROMPTED --> ON_SHIFT: "SUPERVISOR_MARK_PRESENT (Supervisor)"
    CONFIRMED --> ON_SHIFT: "SUPERVISOR_MARK_PRESENT (Supervisor)"
    CONFIRMED --> AT_RISK: "MARK_AT_RISK T+15 (Scheduler)"
    NO_REPLY --> AT_RISK: "MARK_AT_RISK T+15 (Scheduler)"
    AT_RISK --> ON_SHIFT: "SUPERVISOR_MARK_PRESENT (Supervisor)"
    AT_RISK --> NO_SHOW: "SUPERVISOR_MARK_NO_SHOW (Supervisor)"
    LEAVE_REPORTED --> REPLACED: "REPLACEMENT_ACCEPTED (New Assignment)"
    NO_REPLY --> REPLACED: "REPLACEMENT_ACCEPTED (New Assignment)"
    AT_RISK --> REPLACED: "REPLACEMENT_ACCEPTED (New Assignment)"
    NO_SHOW --> REPLACED: "REPLACEMENT_ACCEPTED (New Assignment)"
    ON_SHIFT --> CHECKED_OUT: "SUPERVISOR_CHECKOUT (Supervisor)"
```

---

## 5. Replacement Engine (Section 2.8)

Deterministic, SQL + pure-function engine. **No AI/ML.**

### 5.1 Hard Filters (Boolean Exclusion)
A guard is eligible for slot $S$ only if **all** hold:
1. **Active & off-shift:** `guards.is_active = true` and guard has no overlapping `SCHEDULED`, `PROMPTED`, `CONFIRMED`, or `ON_SHIFT` assignment intersecting $[S.\text{start\_at}, S.\text{end\_at}]$.
2. **Not on leave:** No approved/reported record in `leaves` intersecting $[S.\text{start\_at}, S.\text{end\_at}]$.
3. **Site eligible & not banned:** Row exists in `guard_site_eligibility` with `is_banned = false`; if `sites.requires_armed_licence = true`, guard has `armed_licence_no` with `armed_licence_expiry > S.end_at` (catches licences expiring mid-shift).
4. **No active concurrent offer:** Guard does not currently have another `SENT` unexpired offer `[SUGGESTED]` (prevents double-offering the same guard to two sites simultaneously).
5. **Overtime headroom `[ASSUMPTION: verify]`:** Weekly scheduled+worked hours + slot duration `<= agency.max_weekly_hours` (configurable; statutory limit unverified `[OPEN]`).
6. **Minimum rest gap `[SUGGESTED, ASSUMPTION: verify]`:** Gap since guard's previous assignment end and before guard's next assignment start `>= agency.min_rest_hours` (e.g., 8h default configurable `[OPEN]`).

### 5.2 Soft Ranking (`0–100` Points, `[SUGGESTED]` Weights, Untested)
Each sub-score $s_i \in [0, 1]$, multiplied by weight $w_i$ ($\sum w_i = 100$):

1. **Reliability (`30` pts):** Recency-weighted completion ratio over the last 90 days (30-day window weighted `2x`, 31–90 days `1x`). Numerator = `CHECKED_OUT`/`VERIFIED` shifts; denominator = total non-cancelled, non-`LEAVE_REPORTED` shifts (**approved leaves never penalise reliability**). New guards (`< 5` shifts `[SUGGESTED]`) receive neutral `0.5`.
2. **Distance (`25` pts):** Haversine distance between stored `guards.home_lat/lng` (locality centroid, **no live GPS**) and `sites.lat/lng`: $\max(0, 1 - d_{\text{km}} / 25)$. Missing coordinates default to `0.5`.
3. **Site familiarity (`20` pts):** $\min(1, \text{verified\_shifts\_at\_site\_90d} / 5)$. New guards to site receive `0.0` (or `0.5` only when guard is brand new to agency — keep `0.0` when veteran at other sites so familiar guards rank higher).
4. **Shift affinity (`15` pts):** Historical match ratio for same shift bucket (`DAY` / `NIGHT`): $\text{verified\_shifts\_in\_bucket} / \max(1, \text{total\_verified\_shifts})$, neutral `0.5` if `< 5` shifts.
5. **Cost band (`10` pts):** Relative non-monetary band (`low = 1.0`, `mid = 0.5`, `high = 0.0` `[SUGGESTED]`, default `0.5`) — no rupee values stored.

- **Deterministic tie-break:** `(total_score DESC, reliability_raw DESC, distance_km ASC, guard_id ASC)`.
- **"Why this rank" payload:** API returns top 2–3 human-readable reasons (e.g., `"95% reliable (19/20), 3.2 km away, worked this site 6x"`).
- **Rank-skip rule:** If supervisor chooses a lower-ranked guard than #1, `reason` is mandatory and recorded in `attendance_events`.

### 5.3 Replacement Engine Edge Cases
- **Empty candidate list:** Returns `candidates: []` + exclusion counts by filter (e.g., `12 on shift, 3 banned, 2 expired licence`), enabling `Mark UNFILLED & Alert Owner`.
- **Stale leave data:** Supervisor can still override/mark leave manually if guard calls in sick offline (`leaves` table updated immediately, removing guard from other slots).
- **Guard near overtime limit:** Excluded cleanly if adding full shift exceeds `max_weekly_hours`.
- **Same guard wanted by two sites:** Filter #4 + DB partial unique index on `offers(guard_id) WHERE status = 'SENT'` prevents two sites from holding simultaneous live offers on one guard.
- **Licence expiring mid-shift:** Checked against `S.end_at`, not `now()`.

### 5.4 Honesty Critique & Leaderboard Trade-offs
- **Challenging the moat claim:** The brief describes the replacement engine as the only defensible technical piece. **That ranking math itself is weak as a moat** — any competitor or generic HRMS can write a 5-factor weighted SQL query in one afternoon. The only genuine defensibility would come from **months of supervisor-verified attendance reliability data + operational workflow adoption**, and as of today Pehra has **zero agencies and zero reliability history**.
- **Leaderboard retention argument vs risks:**
  - *Retention moat:* Leaving Pehra forces an agency owner to abandon months of guard reliability records per site.
  - *Risks:* (1) Unfair scoring when supervisors forget to mark `ON_SHIFT` (guard appears `NO_SHOW`); (2) Penalising approved leaves would punish honest guards who reply `2` early — therefore `LEAVE_REPORTED` MUST be excluded from denominator; (3) Supervisor gaming (confirming favoured guards early, delaying disfavoured ones) must be monitored via exception audit logs.

---

## 6. Screens & UI States (Section 2.7)

### 6.1 Supervisor Home (Mobile Web, `360px`+) — All 4 States in Full
Never-again commitments: supervisor never keeps a paper tally, scrolls WhatsApp chats to see who showed up, or guesses site eligibility from memory.

1. **Loading State:** Displays top site-filter header + date, 3 skeleton count chips (`Confirmed`, `Pending`, `At-Risk`), and 3 pulsing placeholder card outlines with text `"Loading today's shifts..."`. Never renders `0` counts while loading.
2. **Success State:**
   - Top bar: Active site selector (`All assigned sites` / specific site), `Last updated HH:MM IST` + explicit `Refresh` button.
   - Three summary pills with text labels + icons (never colour-only): `Present (N)`, `Confirmed (N)`, `Pending (N)`, `At-Risk (N)`.
   - Red `AT_RISK` cards pinned at top, each showing: Guard name & code, Site, Shift `HH:MM–HH:MM`, Status badge (`AT RISK — No confirmation` / `LEAVE — Tabiyat`), and tap targets: `Call` (`tel:` link) and `Mark present` (`<= 2` taps from Home, N09). *(Note: `Find replacement` is omitted until the replacement engine phase is built — no fake buttons.)*
   - Pending & Confirmed collapsible sections below.
3. **Empty State:** Shown **only** when HTTP `200 OK` returns `slots.length === 0` for the active window: displays neutral info card `"No shifts scheduled for your assigned sites in this window"` + `Refresh` button + `"Contact owner if roster is missing"`.
4. **Failure State:** Shown on any network error, timeout, `401`, `403`, or `5xx`: displays high-contrast warning banner `"Could not load shift status — live data unavailable. Do NOT assume 0 At-Risk."` with explicit `Retry` button (and `Sign in again` on `401`). **Count pills show `--`, never `0`.**

### 6.2 All Other Screens — 4-State Matrix

| Screen | Audience | Empty State | Loading State | Success State | Failure State |
|---|---|---|---|---|---|
| **Replacement Ranking** | Supervisor (mobile) | Filter exclusion summary + `Mark Unfilled & Alert Owner` button | Skeleton candidate rows + `"Filtering eligible guards..."` | Ordered cards with score, "why this rank", `Call`, `Send offer` (or active offer 3-min countdown) | Error banner `"Could not load candidates"` + `Retry` (never shows fake empty bench) |
| **Exception Review** | Supervisor / Owner | `"No open exceptions for this date"` | Skeleton list | List of `AT_RISK` / `NO_SHOW` / `UNVERIFIED` / `UNFILLED` items with `Resolve` + mandatory reason input | Error banner preserving unsent reason text + `Retry` |
| **Owner Morning View** | Owner (desktop) | `"No shifts scheduled today — import a roster CSV"` | Summary card & table skeletons | Agency-wide site grid, `AT_RISK` / `UNFILLED` alerts, manual override action | Error banner `"Morning view failed to load"` + `Retry`; counts show `--` |
| **Roster Grid & Import** | Owner (desktop) | `"No slots for selected week — upload CSV or add slot"` | Grid skeleton / `"Validating CSV rows..."` | Weekly site x shift grid + CSV validation summary | Full row-numbered CSV rejection list (`422`) or save failure toast |
| **Guard & Site Profiles** | Owner (desktop) | `"No guards/sites added yet"` / `"No shift history"` | Profile header + timeline skeleton | Eligibility, licences, bans, recent shifts, immutable audit timeline | `404 Not Found` / `"Unable to load profile"` + `Retry` |
| **Reconciliation Report** | Owner (desktop) | `"No shifts in selected month"` | Table skeleton | Per-guard & per-site counts/hours (zero money fields), `Export CSV`, `Lock Month`, `Add Adjustment` | Error banner; lock failure (`409` open exceptions) lists blocking items |
| **Client SLA Report** | Owner (desktop) | `"No closed shifts for site in selected month"` | Report card skeleton | Site summary, cover rate, avg `AT_RISK -> accepted` minutes, CSV/print export | Error banner + `Retry` |
| **Reliability Leaderboard** | Owner (desktop) | `"Insufficient verified history (< 5 shifts)"` | Table skeleton | Ranked guards with score breakdown and `New` badge where `< 5` shifts | Error banner + `Retry` |

---

## 7. End-to-End Traces (Failed Save vs Lost Reply)

### 7.1 Trace 1: Guard Accepts Replacement Offer (`Webhook → DB → WhatsApp`)
1. Guard taps/sends `1` on WhatsApp; Meta delivers `POST /api/webhooks/whatsapp` with `X-Hub-Signature-256` and `provider_message_id`.
2. Express verifies HMAC (`401` on failure), masks phone in logs, and starts PostgreSQL transaction.
3. Insert inbound message into `messages` (`provider_message_id` `UNIQUE`). On unique conflict → commit/return `200 OK` immediately (idempotent replay, N04).
4. Resolve guard by phone (`404`/ignore if unknown; if `>1` guards share phone without `<CODE>`, queue `SHARED_PHONE_DISAMBIGUATION` and commit).
5. Locate active `offers` row (`status = 'SENT'`) for guard. Lock `shift_slots` row with `SELECT ... FROM shift_slots WHERE id = $slot_id FOR UPDATE`.
6. Check `now() <= offer.expires_at` and `shift_slots.status IN ('OPEN', 'AT_RISK')`:
   - **If valid:** Update `offer` → `ACCEPTED`; supersede any other offers; update prior assignment → `REPLACED`; insert new assignment (`CONFIRMED`, `verification = UNVERIFIED`); update `shift_slots.status` → `COVERED`; insert `attendance_events`; enqueue `YES_ACK` outbound message; commit.
   - **If expired / slot already covered:** Update offer → `EXPIRED` (if past due), insert `attendance_events` note, queue `OFFER_ALREADY_FILLED`, commit, return `200 OK` to Meta.
7. **Failed save vs Lost reply:**
   - *Failed save:* DB error during step 6 rolls back transaction (including inbound `messages` row if inside same TX, or marks inbound failed for retry). No `ACCEPTED`, no `REPLACED`, no `COVERED` is saved; webhook returns `500` so Meta retries delivery.
   - *Lost reply:* DB commits step 6, then outbound `YES_ACK` HTTP call to Meta times out. Guard's acceptance **is saved**; outbound job/message stays `FAILED` and retries independently without re-running step 6.

### 7.2 Trace 2: Supervisor Marks Present (`Browser → API → DB → Browser`)
1. Supervisor taps `Mark present` on Home card; browser generates `X-Request-Id: <uuid>` and sends `POST /api/assignments/:id/confirm`.
2. API validates session cookie (`401`) and CSRF token (`403`), verifies `agency_id` and `supervisor_sites` (`403`), checks `X-Request-Id` in `attendance_events.request_id` (if already committed, returns stored `response_snapshot_json` `200 OK` immediately).
3. Inside SQL transaction: lock assignment & slot (`FOR UPDATE`), check month not in `month_locks` (`409`), validate transition `-> ON_SHIFT` via `stateMachine`, update `assignments` (`status = 'ON_SHIFT'`, `verification = 'VERIFIED'`, `confirmed_at = now()`), update `shift_slots.status = 'COVERED'`, insert `attendance_events` (`request_id`), commit, return `200 OK`.
4. **Failed save vs Lost reply:**
   - *Failed save:* Audit insert fails or month is locked → full rollback (`N06`), API returns `500` or `409`, browser shows failure banner and card stays `AT_RISK`.
   - *Lost reply:* DB commits `ON_SHIFT` + `attendance_events`, then 4G drops before browser receives `200 OK`. Browser retries with the **same `X-Request-Id`** (or reloads Home); server finds committed `request_id` and returns `200 OK` with the saved `ON_SHIFT` record instead of throwing a conflict or double-auditing.

---

## 8. PostgreSQL Data Model

All timestamps stored as `TIMESTAMPTZ` (UTC). Guards and sites are **never hard-deleted** once history exists (`is_active = false` soft deactivation).
**Implemented in migrations `001`–`003`:** `user_sessions`, `agencies`, `users`, `supervisor_sites`, `sites`, `guards`, `guard_site_eligibility`, `shift_slots`, `assignments`, `attendance_events` (with `prevent_attendance_events_mutation()` DB trigger blocking `UPDATE`/`DELETE` for all roles).
**Planned (not yet migrated):** `offers`, `leaves`, `messages`, `month_locks`, `adjustments`, `jobs`.

| # | Table | Keys & Core Fields | Uniqueness & Foreign Keys | Deletion & Privacy Rules |
|---|---|---|---|---|
| 1 | `agencies` | **PK** `id` (`uuid`); req: `name`, `timezone` (`'Asia/Kolkata'`), `prompt_lead_minutes`, `max_weekly_hours`, `min_rest_hours`, `created_at` | `UNIQUE(name)` | Never hard-deleted while child rows exist. Scopes all tenant data. |
| 2 | `users` | **PK** `id`; req: `agency_id`, `role` (`OWNER`/`SUPERVISOR`), `name`, `email`, `password_hash`, `is_active`; opt: `phone_e164`, `last_login_at` | `UNIQUE(email)` + `UNIQUE(agency_id, phone_e164) WHERE phone_e164 IS NOT NULL`; FK `agency_id → agencies(id)` | Soft-deactivate (`is_active=false`). `password_hash` never returned in API. |
| 3 | `supervisor_sites` | **PK** `(user_id, site_id)`; req: `agency_id`, `assigned_at` | FKs `agency_id`, `user_id → users(id)`, `site_id → sites(id)` | Hard delete allowed when unassigning supervisor; history remains on `attendance_events`. |
| 4 | `sites` | **PK** `id`; req: `agency_id`, `site_code`, `name`, `requires_armed_licence`, `prompt_lead_minutes`, `is_active`; opt: `lat`, `lng`, `address` | `UNIQUE(agency_id, site_code)`; FK `agency_id` | Deactivate only (`is_active=false`). Client SLA exports scoped to single `site_id`. |
| 5 | `guards` | **PK** `id`; req: `agency_id`, `guard_code`, `name`, `phone_e164`, `whatsapp_opt_in`, `cost_band`, `is_active`; opt: `locality`, `home_lat`, `home_lng`, `armed_licence_no`, `armed_licence_expiry` | `UNIQUE(agency_id, guard_code)`; FK `agency_id`. *(Phone NOT unique — shared phones allowed; duplicate phone triggers API warning!)* | Deactivate only (`is_active=false`). `phone_e164` masked in logs; excluded from client SLA. |
| 6 | `guard_site_eligibility` | **PK** `(guard_id, site_id)`; req: `agency_id`, `is_eligible`, `is_banned`, `updated_at`; opt: `ban_reason` | FKs `agency_id`, `guard_id → guards`, `site_id → sites` | Soft flag (`is_eligible=false` / `is_banned=true`); changes audited. |
| 7 | `shift_slots` | **PK** `id`; req: `agency_id`, `site_id`, `shift_date` (IST date), `shift_bucket` (`DAY`/`NIGHT`), `start_at`, `end_at`, `status`, `created_at` | `UNIQUE(agency_id, site_id, shift_date, start_at, slot_label)` (`slot_label` req); FKs `agency_id`, `site_id` | Never deleted after prompts/assignments exist; cancel via status `CLOSED`. |
| 8 | `assignments` | **PK** `id`; req: `agency_id`, `shift_slot_id`, `guard_id`, `status`, `verification`, `is_active_for_slot`, `assigned_at`; opt: `confirmed_at`, `checked_out_at`, `guard_checkout_reported_at`, `replacement_for_id` | **Partial UNIQUE `(shift_slot_id) WHERE is_active_for_slot = true`**; FKs `agency_id`, `shift_slot_id`, `guard_id` | Never deleted; superseded rows set `status='REPLACED', is_active_for_slot=false`. |
| 9 | `offers` | **PK** `id`; req: `agency_id`, `shift_slot_id`, `guard_id`, `rank_position`, `status`, `sent_at`, `expires_at`; opt: `responded_at`, `rank_reasons_json`, `skip_rank_reason` | **Partial UNIQUE `(shift_slot_id) WHERE status = 'SENT'`** (Q2 one-at-a-time) + **Partial UNIQUE `(guard_id) WHERE status = 'SENT'`**; FKs `agency_id`, `shift_slot_id`, `guard_id` | Never deleted; transitions to terminal status. |
| 10 | `leaves` | **PK** `id`; req: `agency_id`, `guard_id`, `start_at`, `end_at`, `reason_code`, `source` (`WHATSAPP`/`SUPERVISOR`), `created_at`; opt: `assignment_id` | FKs `agency_id`, `guard_id`, `assignment_id` | Never deleted; cancel via `status` if needed. |
| 11 | `messages` | **PK** `id`; req: `agency_id`, `direction` (`IN`/`OUT`), `phone_e164`, `template_key`, `body_redacted`, `delivery_status`, `created_at`; opt: `provider_message_id`, `guard_id`, `assignment_id`, `offer_id` | **`UNIQUE(provider_message_id) WHERE provider_message_id IS NOT NULL`**; FKs `agency_id`, `guard_id` | Never deleted; `phone_e164` restricted to `OWNER`/admin diagnostics and masked in logs. |
| 12 | `attendance_events` | **PK** `id` (`bigserial`); req: `agency_id`, `entity_type`, `entity_id`, `event_type`, `old_state`, `new_state`, `actor_type`, `occurred_at`; opt: `actor_id`, `reason`, `request_id`, `response_snapshot_json`, `metadata_json` | **`UNIQUE(agency_id, request_id) WHERE request_id IS NOT NULL`**; FK `agency_id` | **Append-only.** `REVOKE UPDATE, DELETE` from app DB role (N11) + DB trigger backup guard. |
| 13 | `month_locks` | **PK** `id`; req: `agency_id`, `year_month` (`YYYY-MM`), `locked_by`, `locked_at` | `UNIQUE(agency_id, year_month)`; FKs `agency_id`, `locked_by → users` | Never deleted in V1; corrections go to `adjustments`. |
| 14 | `adjustments` | **PK** `id`; req: `agency_id`, `year_month`, `assignment_id`, `guard_id`, `site_id`, `delta_verified_shifts`, `delta_verified_minutes`, `reason`, `created_by`, `created_at` | FKs `agency_id`, `assignment_id`, `guard_id`, `site_id`, `created_by → users` | Append-only; never updated or deleted. |
| 15 | `jobs` | **PK** `id`; req: `agency_id`, `job_type`, `entity_id`, `run_at`, `status` (`PENDING`/`RUNNING`/`DONE`/`FAILED`/`CANCELLED`), `attempts`, `created_at`; opt: `last_error`, `locked_at` | `UNIQUE(job_type, entity_id) WHERE status IN ('PENDING','RUNNING')`; FK `agency_id` | Prune old `DONE` jobs only after retention window; never store PII in `last_error`. |

---

## 9. Atomic Transaction, Queries, Indexes & Integrity Rule

### 9.1 Atomic Offer-Acceptance Boundary
```sql
BEGIN;
  SELECT id, status FROM shift_slots WHERE id = $1 AND agency_id = $2 FOR UPDATE;
  -- Verify slot IN ('OPEN', 'AT_RISK') and offer.status = 'SENT' and now() <= expires_at
  UPDATE offers SET status = 'ACCEPTED', responded_at = now() WHERE id = $3;
  UPDATE assignments SET status = 'REPLACED', is_active_for_slot = false
    WHERE shift_slot_id = $1 AND is_active_for_slot = true;
  INSERT INTO assignments (...) VALUES (..., 'CONFIRMED', 'UNVERIFIED', true);
  UPDATE shift_slots SET status = 'COVERED' WHERE id = $1;
  INSERT INTO attendance_events (...) VALUES (...);
COMMIT;
```
Any failure in any statement (including `attendance_events`) aborts the entire transaction (N05, N06).

### 9.2 Three Real Queries & Candidate Indexes
1. **Supervisor Home (`GET /api/supervisor/today`):** Fetches today's slots + active assignment + guard summary for assigned sites:
   - *Index:* `CREATE INDEX idx_slots_supervisor_window ON shift_slots (agency_id, site_id, shift_date, status);`
   - *Index:* `CREATE INDEX idx_assignments_active_slot ON assignments (shift_slot_id) WHERE is_active_for_slot = true;`
2. **Replacement Candidates (`GET /api/slots/:id/candidates`):** Finds active eligible guards without overlapping active shifts or leaves:
   - *Index:* `CREATE INDEX idx_elig_site_active ON guard_site_eligibility (agency_id, site_id) WHERE is_eligible = true AND is_banned = false;`
   - *Index:* `CREATE INDEX idx_assignments_guard_window ON assignments (agency_id, guard_id, status) INCLUDE (shift_slot_id);`
3. **Scheduler Due Jobs Poll:** Claims next due timer jobs across workers without double-firing:
   - *Index:* `CREATE INDEX idx_jobs_due ON jobs (run_at) WHERE status = 'PENDING';`

### 9.3 Enforced Database Integrity Rule
- **Rule:** One active assignment per shift slot (`CREATE UNIQUE INDEX uq_one_active_assignment_per_slot ON assignments (shift_slot_id) WHERE is_active_for_slot = true;`) paired with `REVOKE UPDATE, DELETE ON attendance_events FROM pehra_app;`. Even a buggy service function cannot create two simultaneous `ON_SHIFT` guards on one post or erase an audit row.

---

## 10. API Contracts

All error responses follow `{ "error": { "code": "...", "message": "...", "details": [...] } }` (see [BEST_PRACTICES.md](./BEST_PRACTICES.md)).
**Implemented now:** `GET /health`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `GET/POST /api/sites`, `PATCH /api/sites/:id`, `POST /api/sites/:id/deactivate`, `GET/POST /api/guards`, `PATCH /api/guards/:id`, `POST /api/guards/:id/deactivate`, `PUT /api/guards/:guardId/eligibility/:siteId`, `GET /api/supervisor/today`, `POST /api/assignments/:id/confirm`, `GET /api/assignments/:id/audit`.
**Planned (not yet built):** all endpoints marked below outside the implemented list (`webhooks/whatsapp`, `dev/simulator`, `candidates`, `offers`, `checkout`, `exceptions`, `months/lock`, `reconciliation.csv`, `reports/sla`).

| Endpoint | Request | Success (`2xx`) | `401` / `403` / `404` / `409` / `422` |
|---|---|---|---|
| `POST /api/webhooks/whatsapp` | Meta webhook JSON + `X-Hub-Signature-256` | `200` `{ received: true, idempotent: bool }` | `401` bad HMAC; `422` malformed payload (`403/404/409` not returned to Meta — handled internally) |
| `POST /api/dev/simulator/inbound` | `{ fromPhone, body, providerMessageId? }` | `200` `{ processed: true, replyMessages: [...] }` | `404` in production (`ENABLE_WA_SIMULATOR !== 'true'`); `422` empty phone/body; `409` conflict state |
| `GET /api/supervisor/today` | Query: `?siteId=&date=` | `200` `{ counts: {present,confirmed,pending,atRisk}, slots: [...] }` | `401` no session; `403` unassigned `siteId`; `404` unknown `siteId`; `422` bad date |
| `POST /api/assignments/:id/confirm` | Header `X-Request-Id` + `X-CSRF-Token`; Body `{ action: 'PRESENT'|'NO_SHOW', reason? }` | `200` `{ assignment, slot, auditId }` | `401` unauth; `403` unassigned site / bad CSRF; `404` missing assignment; `409` locked month / invalid state; `422` missing reason on `NO_SHOW` |
| `GET /api/slots/:id/candidates` | Path: `:id` (`slot_id`) | `200` `{ slot, activeOffer?, candidates: [...], excludedSummary }` | `401` unauth; `403` unassigned site; `404` slot missing; `409` slot `CLOSED`; `422` invalid UUID |
| `POST /api/slots/:id/offers` | Header `X-Request-Id`; Body `{ guardId, skipRankReason? }` | `201` `{ offer, expiresAt }` | `401` unauth; `403` unassigned site; `404` slot/guard missing; `409` active `SENT` offer exists / slot covered; `422` guard ineligible or missing `skipRankReason` |
| `POST /api/assignments/:id/checkout` | Header `X-Request-Id`; Body `{ reason? }` | `200` `{ assignment, slot }` | `401` unauth; `403` unassigned site; `404` missing; `409` not `ON_SHIFT` / locked month; `422` invalid body |
| `GET /api/exceptions` & `POST /api/exceptions/:id/resolve` | Resolve body `{ resolution: 'VERIFIED'|'NO_SHOW'|'DISPUTED', reason }` | `200` `{ items }` / `{ assignment }` | `401` unauth; `403` unassigned site; `404` missing; `409` locked month / already resolved; `422` blank `reason` |
| `POST /api/months/:ym/lock` | Header `X-Request-Id`; Path `YYYY-MM`; Body `{ acknowledgeExceptions?: bool }` | `201` `{ monthLock }` | `401` unauth; `403` non-`OWNER`; `404` bad route; `409` already locked or unresolved blocking exceptions; `422` bad `YYYY-MM` |
| `GET /api/reconciliation.csv` | Query `?month=YYYY-MM` | `200` `text/csv` (per-guard & per-site shifts/hours; no money) | `401` unauth; `403` non-`OWNER`; `404` no agency; `422` bad `month` |
| `GET /api/reports/sla` | Query `?siteId=&month=YYYY-MM&format=json|csv` | `200` JSON or CSV (scheduled, verified, unfilled, avg cover min) | `401` unauth; `403` non-`OWNER`; `404` unknown `siteId`; `422` invalid params |

---

## 11. Failure Scenarios & Architectural Risks

1. **Meta template rejection or WABA suspension:** Mitigated by `WhatsAppAdapter` decoupling (`F17` simulator first) and `N13` message-economy tracking; still an existential platform risk if Meta rejects Hinglish utility templates.
2. **Scheduler single-process stall (`N03`):** If the Node process crashes or sleeps on cheap hosting (e.g., free-tier spin-down), `T-120` prompts and `T+15` `AT_RISK` timers fire late. Mitigated by never using spin-down tiers in production and alerting if `now() - oldest_due_job > 60s`.
3. **5:40 AM supervisor mobile offline / flaky 4G:** Mitigated by lightweight JSON responses (`< 20 KB`), `X-Request-Id` idempotent retries, and explicit Failure State banners that never fake `0 At-Risk`.
4. **Stale roster drift:** Automated prompts for wrong guards erode trust immediately. Mitigated by atomic CSV validation (`F02`) and explicit owner responsibility before shift start, though human process discipline remains `[ASSUMPTION: verify]`.
