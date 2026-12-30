# Requirements — Pehra

> Owner file for personas, adoption risks, WhatsApp templates, functional & non-functional requirements, edge cases, user journeys, and FR traceability.
> For architecture, state machine, data model, and API contracts see [ARCHITECTURE.md](./ARCHITECTURE.md). For engineering rules see [BEST_PRACTICES.md](./BEST_PRACTICES.md).

---

## 1. Scope, Constraints & Exclusions

- **Product scope `[CONFIRMED]`:** SaaS operational tool for small-to-mid Indian security-guard agencies (150–500 guards) to handle shift confirmation, urgent replacement of no-shows, supervisor-verified attendance, month-end attendance reconciliation, and client SLA reporting.
- **Core rule `[CONFIRMED]`:** Guard WhatsApp replies are convenience signals only. Only an authorised supervisor action can confirm physical attendance (`ON_SHIFT`).
- **20-minute wedge honesty `[CONFIRMED]`:** The wedge *"Fill the 6 AM post in 20 minutes and never fight about attendance at month-end"* measures **minutes from `AT_RISK` to an accepted replacement**, NOT physical arrival at the post. Travel time after acceptance leaves a real physical gap `[ASSUMPTION: verify]`.
- **Never in scope (Won't-Have) `[CONFIRMED]`:**
  - Payroll disbursement, salary calculation, or wage rates
  - PF / ESI / statutory deduction math
  - Native mobile apps (Android/iOS)
  - Live GPS tracking
  - Selfie or biometric attendance
  - Client facility-manager login in V1
  - AI/ML ranking or free-form live chat inbox
- **Project constraints `[CONFIRMED]`:**
  - Solo developer (Harshit Shukla, student / individual developer)
  - One-month target timeline for V1 `[SUGGESTED]` (see [ROADMAP.md](./ROADMAP.md))
  - Limited hosting budget (single-region, minimal infrastructure; see [TECH_STACK.md](./TECH_STACK.md))
  - Developer must be able to read, debug, and explain every line of code without black-box magic

---

## 2. Personas (Section 2.1)

All descriptive device, literacy, and behavioural traits below are `[ASSUMPTION: verify]` — **zero agency interviews have been conducted as of 30 December 2026**.

| Persona | Who They Are | Device & Literacy `[ASSUMPTION: verify]` | When They Touch Pehra `[CONFIRMED]` | Harsh Adoption Truth `[CONFIRMED]` / `[ASSUMPTION: verify]` |
|---|---|---|---|---|
| **Guard** | Frontline static or patrolling security guard employed by the agency | Basic Android or shared family/roommate phone; low-to-mid literacy (reads Roman Hinglish or Hindi); patchy prepaid mobile data | Replies to shift prompt, reports leave with reason, accepts/declines replacement offers, sends check-out | Will ignore messages when sleeping, travelling, or out of data; a WhatsApp `YES` proves intent at best, never presence at the post |
| **Supervisor** | Field supervisor managing 1–N assigned client sites per shift | Mid/low Android phone; comfortable using WhatsApp voice/text, dislikes multi-field web forms | 5:40 AM mobile-web home screen, confirming `ON_SHIFT`, triggering replacements, handling check-out & end-of-day exceptions | **Make-or-break user.** An immutable audit trail exposes their own shortcuts (e.g., covering for a friend or leaving a post unmanned), so expect active or passive resistance |
| **Agency Owner** | Owner or ops manager of a 150–500 guard agency | Desktop browser in office + smartphone on the move | Morning overview, roster setup/import, unresolved exceptions, month-end reconciliation, client SLA export | Buys the software, yet may resist transparent records if informal attendance padding currently hides short-staffing from clients |
| **Facility Manager (Client)** | Client-side site manager at a housing society, warehouse, office, or plant | Email or PDF viewer | Receives client SLA report only; **no login in V1** | Not an active user. May weaponise accurate SLA logs to levy penalties or renegotiate contracts, so the agency owner controls if and when reports are exported/sent |

---

## 3. Why They Will Use It / Why They Will Not (Section 2.2)

### Why Agencies Will Use Pehra `[CONFIRMED]` / `[ASSUMPTION: verify]`
1. **Faster cover at shift change:** Supervisors stop dialling 15 random numbers from memory and instead see eligible, off-shift guards ranked with contact actions in one place.
2. **One defensible record at month-end:** Replaces torn paper registers and buried WhatsApp group threads with a single locked reconciliation export showing verified vs unverified/disputed shifts.
3. **Evidence in client contract reviews:** Gives the agency owner timestamped proof of replacement efforts and post coverage when a facility manager challenges billing or SLA compliance.

### Why Pehra Will Fail `[CONFIRMED]` / `[ASSUMPTION: verify]`
1. **Supervisors keep calling instead:** At 5:45 AM under panic, a supervisor falls back to phone calls and never opens the mobile web app.
2. **No spare bench to rank:** Small agencies running at 100% utilisation have zero eligible off-shift guards; ranking an empty list solves nothing.
3. **Setup data entry never finishes:** Owners abandon onboarding before entering 150–500 guards, site eligibility, armed licences, and localities.
4. **Rosters go stale within a week:** Manual swaps happen verbally, the roster drifts from reality, and shift prompts fire for the wrong guards.
5. **Guards do not reply:** Prepaid data off, shared phones, or notification fatigue leave most shifts in `NO_REPLY`, turning the workflow into manual supervisor overrides.
6. **Owner does not want the audit trail:** If an agency profits from unverified billing or informal adjustments, immutable logs become a liability to the buyer.
7. **WhatsApp policy, billing, or account blocks:** Template rejections, missing opt-ins, per-message utility charges (see Section 8), or WABA quality throttling break the guard channel.

---

## 4. User Roles & Business Rules

### 4.1 User Roles `[CONFIRMED]`
- **`OWNER`** (Agency Owner / Admin): Full access within their own `agency_id` — manages sites, guards, eligibility, licences, client bans, rosters, month locks, adjustments, reconciliation CSV, and client SLA reports.
- **`SUPERVISOR`**: Mobile-web access strictly scoped to rows in `supervisor_sites` within their own `agency_id` — views today's slots, confirms/rejects `ON_SHIFT`, initiates replacement offers, marks manual guard actions, verifies check-out, and resolves end-of-day exceptions. Cannot access unassigned sites, cannot unlock months, and cannot alter roster setup.
- **Guard (No web login) `[CONFIRMED]`:** Interacts exclusively via WhatsApp (or local simulator in dev) mapped by phone number + guard reference code.
- **Facility Manager (No login in V1) `[CONFIRMED]`:** Receives exported SLA report outside the system.

### 4.2 Core Business Rules `[CONFIRMED]` / `[SUGGESTED]`
- **BR-01 (Source of truth) `[CONFIRMED]`:** Only an authenticated `SUPERVISOR` (for an assigned site) or `OWNER` can transition an assignment to `ON_SHIFT`. Guard replies never mark attendance.
- **BR-02 (Tenant isolation) `[CONFIRMED]`:** Every operational table carries `agency_id`; every API query enforces `agency_id = req.user.agency_id`. Cross-agency reads or writes are impossible.
- **BR-03 (Append-only audit trail) `[CONFIRMED]`:** Every state change, supervisor override, or rank-skip requires an audit row in `attendance_events` written in the same database transaction. Application database credentials have no `UPDATE` or `DELETE` privilege on `attendance_events`.
- **BR-04 (Mandatory override reason) `[CONFIRMED]`:** Any manual supervisor action replacing a missing guard response, overriding a status, or picking a lower-ranked replacement requires a non-empty `reason` string.
- **BR-05 (Immutable month lock) `[CONFIRMED]`:** Once an `OWNER` locks a `(agency_id, month)`, historical shifts, assignments, and audit events for that month cannot be edited. Corrections require a new `adjustments` entry referencing the original assignment.
- **BR-06 (No money math) `[CONFIRMED]`:** Pehra stores shift counts, hours, verification status, and optional relative cost-band labels (`low`/`mid`/`high` `[SUGGESTED]` for ranking only). It never stores wage rates, rupee totals, PF, or ESI.
- **BR-07 (Prompt & offer timing) `[SUGGESTED, Q1/Q2 defaults]`:** Default first shift prompt fires at `T-120` minutes (configurable per site), reminder at `T-30`, pending alert on supervisor home at `T-10`, and `AT_RISK` transition at `T+15` if not `ON_SHIFT`. Replacement offers are sent one at a time with a 3-minute (`180s`) expiry.
- **BR-08 (Rest gap & overtime limits) `[ASSUMPTION: verify]`:** Hard filters enforce configurable max weekly hours and minimum rest hours between consecutive shifts. Exact statutory caps under Indian labour laws / PSARA are `[OPEN]`.

---

## 5. Guard WhatsApp Message Templates (Section 2.4)

Language: **Roman-script Hinglish** `[CONFIRMED, Q3 default]`. Variables inside `{}` are populated server-side.

| Template Key | Trigger | Exact Message Text |
|---|---|---|
| `SHIFT_PROMPT` | Scheduled prompt (`T-120` default) & reminder (`T-30`) | `Namaste {name}. Kal/Aaj {site} par {start}-{end} duty hai. Reply karein: 1 = YES, aaunga. 2 = LEAVE, nahi aa paunga. (Ref {code})` |
| `YES_ACK` | Guard replies `1` / YES intent on open prompt | `Theek hai {name}, duty confirm. Site pahunch kar supervisor {supervisor} se attendance confirm karwayein.` |
| `LEAVE_ACK` | Guard replies `2` / LEAVE intent on open prompt | `Leave note ho gayi. Reason bhejein: 1 = Tabiyat, 2 = Ghar ka kaam, 3 = Other. Supervisor ko bata diya gaya hai.` |
| `REPLACEMENT_OFFER` | Supervisor sends offer to ranked guard | `{name}, {site} par aaj {start}-{end} duty khaali hai. 1 = Haan, aa raha hoon. 2 = Nahi. {expiry} tak reply karein. (Ref {code})` |
| `OFFER_ALREADY_FILLED` | Guard replies `1` after offer expired/superseded or slot covered | `Dhanyavaad {name}, yeh duty kisi aur ko mil chuki hai. Aapko aane ki zaroorat nahi.` |
| `CHECKOUT_PROMPT` | End-of-shift window (`T_end` `[SUGGESTED]`) | `{name}, {site} ki duty khatam? 1 = Haan, nikal raha hoon. 2 = Abhi duty par hoon.` |
| `UNCLEAR_REPLY` | Inbound message cannot be mapped cleanly to `1` or `2` | `Samajh nahi aaya. Sirf number bhejein: 1 ya 2.` |
| `SHARED_PHONE_DISAMBIGUATION` `[SUGGESTED]` | Two active guards share the same WhatsApp phone number | `Is number par ek se zyada guards hain. Apna guard code aur option bhejein (jaise: {examples}).` |

---

## 6. Functional Requirements

### Must-Have Requirements

#### F01 — Master Data Management (Sites, Guards, Eligibility, Licences, Client Bans)
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `OWNER`
- **Trigger:** Owner submits create/update/deactivate form in desktop web UI.
- **Visible Result:** Updated site list, guard roster profile, eligibility matrix, licence expiry badge, or ban flag persisted and visible immediately.
- **Success Case:** Creating a guard with unique `guard_code`, valid Indian phone (`+91` / 10-digit), optional locality/coordinates `[SUGGESTED]`, optional armed-licence number/expiry, and site eligibility saves to PostgreSQL and writes an audit event (shared phones are permitted and return a non-blocking duplicate-phone warning).
- **Failure Case:** Duplicate `guard_code`, missing required fields (`guard_code`, `name`, `phone`), invalid Indian phone format, or invalid/past `licence_expiry` when supplied is **rejected with `422`**; UI shows field-level error and preserves the draft form; **nothing is written to `guards` or `guard_site_eligibility`**. Deactivating a guard never deletes historical assignments.
- **Acceptance Criteria:**
  - *Given* an authenticated `OWNER` for Agency A, *when* they mark Guard G banned from Site S, *then* G is excluded from `F10` replacement candidates for Site S and the ban is logged.
- **What breaks without it:** Every downstream workflow (prompts, eligibility filters, replacement ranking, reconciliation) lacks valid entities.

#### F02 — Roster & Shift Slot Creation + Validated CSV Import
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `OWNER`
- **Trigger:** Owner creates shift slots manually or uploads a CSV roster file.
- **Visible Result:** `shift_slots` (`OPEN`) and initial `assignments` (`SCHEDULED`) appear on the morning view and roster grid.
- **Success Case:** Validated rows create shift slots (including overnight shifts where `end_at > start_at` across UTC date boundary) and assignments inside one transaction, generating prompt jobs.
- **Failure Case:** If any CSV row has an unknown `guard_code`, unknown `site_code`, overlapping shift for the same guard, or invalid timestamp, **the entire CSV batch is rejected with `422`**; UI displays exact row numbers and reasons; **zero slots or assignments are saved**.
- **Acceptance Criteria:**
  - *Given* a 50-row CSV with an overlap on row 37, *when* uploaded, *then* `0` rows are inserted and row 37's overlap error is returned.
- **What breaks without it:** Stale or malformed rosters trigger shift prompts for double-booked or non-existent guards.

#### F03 — Role-Based Sign-In & Tenant / Site Isolation
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `OWNER`, `SUPERVISOR`
- **Trigger:** User submits credentials to sign in, or calls any protected API endpoint.
- **Visible Result:** Signed-in user lands on Supervisor Home (`SUPERVISOR`) or Owner Morning View (`OWNER`) scoped strictly to permitted agency/sites.
- **Success Case:** Valid credentials establish a PostgreSQL-backed `httpOnly` + `sameSite` session (`agency_id`, `role`, `user_id`) and CSRF token; `SUPERVISOR` queries filter by `supervisor_sites`.
- **Failure Case:** Invalid credentials return `401`; expired session redirects to sign-in; `SUPERVISOR` requesting an unassigned site or another agency's resource is **rejected with `403`**; UI shows "Access denied"; **no data from that site/agency is returned or modified**.
- **Acceptance Criteria:**
  - *Given* Supervisor S1 assigned only to Site A, *when* S1 requests `/api/supervisor/today?siteId=siteB` or `/api/reconciliation`, *then* the API returns `403 Forbidden`.
- **What breaks without it:** One agency can read or falsify another agency's guard records, or an unauthorised user can mark `ON_SHIFT`.

#### F04 — Scheduled Shift Prompts (Once Per Assignment)
- **Tag:** `[CONFIRMED]` (timing `[SUGGESTED, Q1 default]`) | **MoSCoW:** Must
- **Actor:** System Scheduler
- **Trigger:** Job due time (`start_at - site.prompt_lead_minutes`, default `120` min; reminder at `T-30` if still `PROMPTED`).
- **Visible Result:** Assignment moves `SCHEDULED → PROMPTED`; outbound `SHIFT_PROMPT` logged in `messages` and dispatched via WhatsApp adapter.
- **Success Case:** Job claims assignment row safely, sends template message once, records `provider_message_id` and `attendance_events` row.
- **Failure Case:** If WhatsApp adapter returns a provider error or timeout, **job stays retryable (`attempts < max`) and assignment does NOT falsely record sent**; after max retries, failure is surfaced on Supervisor Home and Owner alerts; duplicate scheduler ticks never send a second initial prompt.
- **Acceptance Criteria:**
  - *Given* an assignment at `T-120` in `SCHEDULED`, *when* two scheduler workers poll concurrently, *then* exactly one prompt is sent and one `PROMPTED` transition is audited.
- **What breaks without it:** Guards receive no advance prompt or get spammed by duplicate prompts.

#### F05 — Inbound Guard Reply Parsing
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** Guard (via WhatsApp webhook / local simulator)
- **Trigger:** Inbound message arrives for a guard phone number.
- **Visible Result:** Assignment updates (`CONFIRMED` or `LEAVE_REPORTED`), or `UNCLEAR_REPLY` / `OFFER_ALREADY_FILLED` / `SHARED_PHONE_DISAMBIGUATION` is sent back.
- **Success Case:** Exact digits (`1`, `2`) or whitelisted Hinglish phrases (`"haan"`, `"aa raha hu"`, `"nahi aa paunga"`, `"chhutti"`) `[SUGGESTED]` map deterministically to the open prompt, offer, or check-out; duplicate `provider_message_id` is ignored idempotently.
- **Failure Case:** Invalid webhook signature is **rejected with `401`** and nothing is saved. Unrecognised text triggers `UNCLEAR_REPLY` without mutating assignment state. Late `1` after slot replacement sends `OFFER_ALREADY_FILLED` without reopening the slot.
- **Acceptance Criteria:**
  - *Given* an assignment already `REPLACED`, *when* the original guard replies `"1"`, *then* the assignment stays `REPLACED`, the replacement stays intact, and `OFFER_ALREADY_FILLED` is sent.
- **What breaks without it:** Guards cannot self-report intent or leave, and duplicate webhooks corrupt shift state.

#### F06 — Guard Leave Reporting with Reason Code
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** Guard
- **Trigger:** Guard replies `2` (or leave keyword) to `SHIFT_PROMPT`, followed by reason `1`/`2`/`3`.
- **Visible Result:** Assignment moves `PROMPTED → LEAVE_REPORTED`, slot moves `OPEN → AT_RISK` (if within active cover window `[SUGGESTED]` or immediately upon leave so supervisor can cover), `LEAVE_ACK` sent, and supervisor sees an `AT_RISK` card.
- **Success Case:** Leave record saved in `leaves` (`reason_code`: `ILLNESS` / `FAMILY` / `OTHER` or `UNSPECIFIED` if guard stops after `2`), `attendance_events` written, supervisor alerted on Home.
- **Failure Case:** If guard sends an invalid reason (`"9"`) after `LEAVE_ACK`, **reason code is NOT overwritten with invalid data**; `UNCLEAR_REPLY` (`1`/`2`/`3`) is sent while leave remains `LEAVE_REPORTED` (`UNSPECIFIED`).
- **Acceptance Criteria:**
  - *Given* a guard in `PROMPTED`, *when* they reply `2` then `1`, *then* assignment becomes `LEAVE_REPORTED`, slot becomes `AT_RISK`, and leave reason `ILLNESS` is stored.
- **What breaks without it:** Planned absences surface only after shift start instead of giving supervisors lead time to replace.

#### F07 — Automated `NO_REPLY` and `AT_RISK` Timers
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** System Scheduler
- **Trigger:** Scheduled timer at `T-10` (pending visibility / `NO_REPLY` flag if unconfirmed) and `T+15` (if assignment is not `ON_SHIFT`).
- **Visible Result:** Unconfirmed `PROMPTED` moves to `NO_REPLY` (`T-10` `[SUGGESTED]`), and any slot without an `ON_SHIFT` supervisor confirmation at `T+15` moves to `AT_RISK` (even if guard previously replied `YES` / `CONFIRMED` — catches YES-but-no-show).
- **Success Case:** Scheduler transitions eligible rows inside atomic transaction with `attendance_events`, surfacing red cards on Supervisor Home.
- **Failure Case:** If assignment was already confirmed `ON_SHIFT` by supervisor at `T+05`, **timer transition is rejected/no-op**; supervisor still sees `ON_SHIFT` (`VERIFIED`), and **no `AT_RISK` or `NO_REPLY` downgrade is saved**.
- **Acceptance Criteria:**
  - *Given* Guard G replied `1` (`CONFIRMED`) at `T-110` but supervisor has not marked `ON_SHIFT` by `T+15`, *when* the `T+15` timer runs, *then* assignment and slot transition to `AT_RISK`.
- **What breaks without it:** YES-but-no-show guards silently leave posts unmanned with no alert.

#### F08 — Supervisor Mobile-Web Home (Confirmed / Pending / At-Risk)
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `SUPERVISOR`
- **Trigger:** Supervisor opens mobile-web home or taps refresh.
- **Visible Result:** Summary counts (`Present`, `Confirmed`, `Pending`, `At-Risk`) plus urgent red `AT_RISK` cards first with `Call` and `Mark present` actions (and `Find replacement` only once F10/F11 are built) plus pending/confirmed lists.
- **Success Case:** Returns assigned-site slots for the active shift window within `< 3s` (N01), usable on `360px` screens with text/icon status badges (never colour-only).
- **Failure Case:** If API/network fails or returns `5xx`/`401`, **UI displays an explicit failure banner with Retry — never `0 At-Risk` or blank empty-state copy**.
- **Acceptance Criteria:**
  - *Given* 2 `AT_RISK` slots and 1 API failure simulation, *when* API fails, *then* the screen shows the error banner and retry button rather than `0 At-Risk`.
- **What breaks without it:** Supervisors return to paper registers and phone calls because they cannot trust what is missing.

#### F09 — Supervisor Attendance Confirmation / Rejection (Only Path to `ON_SHIFT`)
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `SUPERVISOR` (or `OWNER` override)
- **Trigger:** Supervisor taps `Mark present` (2 taps max from Home, N09) or `Mark No-Show` / `Reject`.
- **Visible Result:** Assignment moves to `ON_SHIFT` (`verification = VERIFIED`) or `NO_SHOW` (`slot = AT_RISK`), card updates immediately.
- **Success Case:** Atomic transaction updates `assignments`, updates `shift_slots` (`COVERED`), and appends `attendance_events` with `actor_id`, timestamp, and optional/mandatory `reason`.
- **Failure Case:** If slot belongs to an unassigned site (`403`), month is locked (`409`), or audit write fails (`500`), **entire DB transaction rolls back, error banner is shown, and assignment does NOT enter `ON_SHIFT`**.
- **Acceptance Criteria:**
  - *Given* an assignment in `CONFIRMED` or `AT_RISK`, *when* supervisor confirms presence, *then* assignment becomes `ON_SHIFT`, slot becomes `COVERED`, and `attendance_events` gains 1 immutable row.
- **What breaks without it:** Guard WhatsApp replies become fake attendance, destroying the core truth guarantee of Pehra.

#### F10 — Eligible Ranked Replacement List with Reasons
- **Tag:** `[CONFIRMED]` (weights `[SUGGESTED]`) | **MoSCoW:** Must
- **Actor:** `SUPERVISOR` (or `OWNER`)
- **Trigger:** Supervisor taps `Find replacement` on an `AT_RISK` or `LEAVE_REPORTED` slot.
- **Visible Result:** Ordered list of eligible guards with total score (`0–100`), sub-score breakdown ("why this rank"), phone link, and `Send offer` button.
- **Success Case:** Applies all hard filters (off-shift, not on leave, site-eligible, valid armed licence if required, not banned, not double-booked, overtime headroom, rest gap `[SUGGESTED]`), computes deterministic score, and returns in `< 2s` (N02).
- **Failure Case:** If zero guards pass hard filters, **returns empty-candidate state with filter rejection summary and triggers `Mark UNFILLED & Alert Owner` action**; never suggests an ineligible or banned guard.
- **Acceptance Criteria:**
  - *Given* Guard G1 has an expired armed licence for an armed site, *when* candidates load, *then* G1 does not appear in the ranked list.
- **What breaks without it:** Supervisors call ineligible or banned guards by guesswork, wasting critical replacement minutes.

#### F11 — Sequential Replacement Offer & Atomic First-Wins Acceptance
- **Tag:** `[CONFIRMED]` (one-at-a-time 3-min expiry `[SUGGESTED, Q2 default]`) | **MoSCoW:** Must
- **Actor:** `SUPERVISOR` (sends offer), Guard (accepts/declines)
- **Trigger:** Supervisor taps `Send offer` for a chosen guard (if not rank #1, mandatory reason logged); guard replies `1` before expiry.
- **Visible Result:** Offer created (`SENT`, `expires_at = now + 3 min`), WhatsApp `REPLACEMENT_OFFER` sent; on acceptance, old assignment becomes `REPLACED`, new assignment created (`CONFIRMED`), slot becomes `COVERED` (awaiting physical `ON_SHIFT` check-in).
- **Success Case:** Row-level lock on `shift_slots` ensures only the first valid acceptance commits; any concurrent or subsequent acceptance is marked `SUPERSEDED` and guard receives `OFFER_ALREADY_FILLED`.
- **Failure Case:** Sending a second concurrent offer while an active `SENT` offer exists for the same slot is **rejected with `409`** (Q2 one-at-a-time rule); supervisor sees active offer countdown. Reply after `expires_at` is rejected (`EXPIRED`) and guard receives `OFFER_ALREADY_FILLED` / expiry notice; **no new assignment is created**.
- **Acceptance Criteria:**
  - *Given* two concurrent `1` replies on two offers/retries for the same slot, *when* processed simultaneously, *then* exactly 1 succeeds (`200`/atomic commit) and the second gets `409`/rejected without creating a second active assignment.
- **What breaks without it:** Two replacement guards arrive at the same gate, causing client disputes and double-billing fights.

#### F12 — Append-Only Attendance Audit Trail
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** System (on behalf of any state-changing actor)
- **Trigger:** Every transition on `shift_slots`, `assignments`, `offers`, `month_locks`, `adjustments`, or manual overrides.
- **Visible Result:** Chronological audit log visible on guard/site/exception views showing `actor_id`, `actor_role`, `event_type`, `old_state`, `new_state`, `reason`, `occurred_at`.
- **Success Case:** Inserted inside the same SQL transaction as the domain mutation.
- **Failure Case:** Any attempt by app code to `UPDATE` or `DELETE` `attendance_events` is blocked by PostgreSQL role permissions (`REVOKE UPDATE, DELETE`); if an audit insert fails, **the parent state change is rolled back** (N06).
- **Acceptance Criteria:**
  - *Given* an audit write failure simulated mid-transaction during `Mark present`, *when* the request runs, *then* `assignments.status` remains unchanged and API returns `500`.
- **What breaks without it:** Supervisors or owners can silently rewrite history, violating Pehra's one job.

#### F13 — End-of-Shift Check-Out & Supervisor Verification
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** Guard (WhatsApp), `SUPERVISOR` (verifies)
- **Trigger:** System sends `CHECKOUT_PROMPT` at shift end (or supervisor initiates check-out manually).
- **Visible Result:** Guard reply `1` records `guard_checkout_reported_at`; supervisor verification moves assignment `ON_SHIFT → CHECKED_OUT` and closes slot (`CLOSED`).
- **Success Case:** Verified shift logs exact `verified_minutes` and `verification = VERIFIED`.
- **Failure Case:** Guard reply `1` alone when guard was never marked `ON_SHIFT` is **rejected from setting `CHECKED_OUT`**; supervisor sees an `UNVERIFIED` exception card on EOD review, and **`CHECKED_OUT` / `VERIFIED` is NOT saved**.
- **Acceptance Criteria:**
  - *Given* an assignment in `ON_SHIFT`, *when* guard replies `1` to check-out and supervisor verifies, *then* assignment becomes `CHECKED_OUT` and slot becomes `CLOSED`.
- **What breaks without it:** Guards leave early or stay unverified, causing hours mismatches in month-end reconciliation.

#### F14 — End-of-Day Exception Review
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `SUPERVISOR`, `OWNER`
- **Trigger:** Supervisor or Owner opens Exceptions screen at end of shift/day.
- **Visible Result:** Queue of unresolved `AT_RISK`, `NO_REPLY`, `UNFILLED`, guard-checked-out-without-`ON_SHIFT`, or `DISPUTED` assignments with one-click resolution (`VERIFIED`, `NO_SHOW`, `DISPUTED`) + mandatory reason.
- **Success Case:** Resolving an exception sets `verification` (`VERIFIED` or `DISPUTED`), logs `attendance_events`, and removes item from open queue.
- **Failure Case:** Submitting a resolution without a reason or on a locked month is **rejected (`422` / `409`)**; UI highlights missing reason; **state does not change**.
- **Acceptance Criteria:**
  - *Given* an open exception with empty reason text, *when* supervisor submits, *then* API returns `422` and exception stays open.
- **What breaks without it:** Unresolved anomalies pile up until month-end when nobody remembers what happened on the 4th of the month.

#### F15 — Month-End Attendance Reconciliation, CSV Export & Month Lock
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Must
- **Actor:** `OWNER`
- **Trigger:** Owner views month summary, exports CSV, or clicks `Lock Month`; post-lock corrections use `Add Adjustment`.
- **Visible Result:** Per-guard and per-site counts & hours (`scheduled`, `verified`, `unverified`, `disputed`, `replaced`, `unfilled`), downloadable CSV, and immutable month-lock badge.
- **Success Case:** Export aggregates verified vs exception hours with zero rupee/PF/ESI fields; locking inserts `month_locks` row; post-lock corrections insert an `adjustments` row + audit event without mutating prior assignments.
- **Failure Case:** Locking a month while unresolved `AT_RISK` or `UNVERIFIED` exceptions exist (unless explicitly acknowledged/marked `DISPUTED` `[SUGGESTED]`) or editing a locked assignment directly is **rejected (`409`)**; UI prompts to resolve exceptions or create an adjustment; **locked rows remain untouched**.
- **Acceptance Criteria:**
  - *Given* April 2026 is locked, *when* an owner tries to change an April assignment status directly, *then* API returns `409 Conflict` and requires an `adjustments` entry instead.
- **What breaks without it:** Month-end disputes restart because numbers can still be silently edited after export.

#### F17 — Local WhatsApp Simulator (Disabled in Production)
- **Tag:** `[CONFIRMED]` (Q4 default) | **MoSCoW:** Must
- **Actor:** Developer / Demo Evaluator
- **Trigger:** Development test or 1-minute demo triggers inbound guard reply or views outbound messages in local simulator UI/API.
- **Visible Result:** Outbound WhatsApp templates logged visibly; inbound clicks/replies flow through the exact same webhook parser as production Meta Cloud API.
- **Success Case:** End-to-end shift prompt, leave, replacement offer acceptance, and check-out work locally with zero Meta WABA account needed.
- **Failure Case:** Calling simulator endpoints when `NODE_ENV=production` or `ENABLE_WA_SIMULATOR !== "true"` is **rejected (`404` — route not mounted)**; **no simulated inbound message can ever reach production state**.
- **Acceptance Criteria:**
  - *Given* `NODE_ENV=production`, *when* `POST /api/dev/simulator/inbound` is called, *then* server returns `404 Not Found`.
- **What breaks without it:** Solo developer cannot build or verify the state machine and concurrency rules until Meta business verification completes.

### Should-Have & Could-Have Requirements

#### F16 — Client SLA Report (Owner-Controlled Export)
- **Tag:** `[CONFIRMED]` (fallback to CSV if late) | **MoSCoW:** Should
- **Actor:** `OWNER`
- **Trigger:** Owner selects site + month and clicks `Generate Client SLA Report` (CSV/printable PDF view).
- **Visible Result:** Site-level scheduled slots, verified filled slots, unfilled slots, average `AT_RISK → acceptance` cover time, and supervisor confirmation rate.
- **Success Case:** Generates downloadable CSV (or print-friendly view) scoped to one client site without exposing internal guard phone numbers or adjustment reasons unless toggled.
- **Failure Case:** Requesting SLA report by a `SUPERVISOR` or for another agency is **rejected with `403`**; UI shows "Owner access required"; **nothing is exported**.
- **Acceptance Criteria:**
  - *Given* `OWNER` requests Site S SLA for a locked month, *when* generated, *then* filled vs unfilled counts match `F15` reconciliation totals for Site S.

#### F18 — Guard & Site Profiles (History & Audit View)
- **Tag:** `[CONFIRMED]` | **MoSCoW:** Should
- **Actor:** `OWNER`
- **Trigger:** Owner opens a guard or site profile page.
- **Visible Result:** Guard reliability summary, licences, bans, recent shifts, and audit timeline; site assigned supervisors, active bans, and recent cover history.
- **Success Case:** Loads scoped history with masked/role-gated PII.
- **Failure Case:** Guard/site ID outside owner's `agency_id` is **rejected with `404`**; UI shows "Profile not found"; **no cross-tenant data is returned or saved**.
- **Acceptance Criteria:**
  - *Given* Guard G has 3 `VERIFIED` and 1 `NO_SHOW` shifts, *when* owner opens G's profile, *then* all 4 shifts and their audit events appear in reverse chronological order.

#### F19 — Reliability Leaderboard
- **Tag:** `[CONFIRMED]` (cut first after F20 if late) | **MoSCoW:** Could
- **Actor:** `OWNER`
- **Trigger:** Owner opens Reliability Leaderboard view.
- **Visible Result:** Ranked table of guards by recency-weighted attendance reliability (`VERIFIED` vs `NO_SHOW`, **excluding approved leaves**).
- **Success Case:** Shows score breakdown and minimum shift threshold (`>= 5` shifts `[SUGGESTED]`) so new guards are marked `New` instead of penalised.
- **Failure Case:** If `attendance_events` data is below threshold for all guards, displays clear "Insufficient verified history" empty state instead of misleading rankings.
- **Acceptance Criteria:**
  - *Given* Guard G takes 2 approved `LEAVE_REPORTED` days and completes 10 `VERIFIED` shifts, *when* leaderboard computes, *then* approved leaves do not lower G's reliability score.

#### F20 — Roster Grid Drag-and-Drop
- **Tag:** `[CONFIRMED]` (first feature cut if late) | **MoSCoW:** Could
- **Actor:** `OWNER`
- **Trigger:** Owner drags a guard badge onto an unassigned shift cell in the desktop roster grid.
- **Visible Result:** Calls standard assignment update API with hard-filter validation.
- **Success Case:** Valid drop assigns guard and updates grid cell.
- **Failure Case:** Dropping an ineligible/double-booked guard is **rejected (`422`)** and cell snaps back with reason toast.
- **Acceptance Criteria:**
  - *Given* Guard G is banned from Site S, *when* owner drops G onto Site S slot, *then* API rejects with `422` and cell remains unassigned.

---

## 7. Edge Cases Mapped to FR IDs (Section 2.6)

| # | Edge Case | Mapped FR | Expected Behaviour | Verification Test |
|---|---|---|---|---|
| 1 | Hinglish intents (`"haan"`, `"aa raha hu"`, `"nahi aa paunga"`, `"chhutti"`) | F05, F06 | Normalise trim/lowercase against explicit Hinglish allowlist; map to `YES` or `LEAVE`. Never guess beyond allowlist. | Unit test parser with 10+ Hinglish variants + punctuation. |
| 2 | Ambiguous text (e.g., `"ok"`, `"dekhta hu"`, `"hello"`) | F05 | Do not mutate assignment state; reply with `UNCLEAR_REPLY` (`1` or `2`). | Unit + webhook integration test asserting state unchanged & `UNCLEAR_REPLY` queued. |
| 3 | Late `YES` after replacement was assigned | F05, F11 | Original assignment stays `REPLACED`; reply `OFFER_ALREADY_FILLED`; log inbound message in `messages`. | Integration test: replace guard -> original guard sends `1` -> slot stays with replacement. |
| 4 | `YES`-but-no-show | F07, F09 | Guard stays `CONFIRMED`, timer triggers `AT_RISK` at `T+15` if supervisor has not marked `ON_SHIFT`; supervisor can mark `NO_SHOW` + find replacement. | Scheduler + API test: `CONFIRMED` without `ON_SHIFT` transitions to `AT_RISK` at `T+15`. |
| 5 | Two guards on one shared phone | F05 | Lookup returns `>1` active guards for `from_phone` with open prompts/offers; reply with `SHARED_PHONE_DISAMBIGUATION` requiring `<CODE> 1` or `<CODE> 2`. | Integration test: two guards share phone, unprefixed `1` prompts disambiguation, `G104 1` confirms only `G104`. |
| 6 | Guard has no data or no WhatsApp | F09, F11 | Supervisor marks `ON_SHIFT`, `LEAVE_REPORTED`, or accepts offer manually via web UI with mandatory `reason`; audited as `SUPERVISOR_MANUAL`. | API test: supervisor manual confirm without prior `PROMPTED`/`CONFIRMED` succeeds with reason and audit row. |
| 7 | Supervisor override (including picking lower-ranked guard) | F09, F10, F12 | Mandatory non-empty `reason` enforced server-side (`422` if blank); written into `attendance_events`. | API test: override with `""` fails `422`; with reason succeeds and stores reason. |
| 8 | Duplicate webhook delivery | F05, N04 | `messages.provider_message_id` `UNIQUE` constraint catches duplicate; returns `200 OK` idempotently with zero duplicate transition/reply. | Concurrency/integration test: send identical webhook payload 5 times -> 1 DB mutation. |
| 9 | Out-of-order messages | F05 | State machine validates `(current_state, event)`; stale event (e.g., delayed `PROMPT` reply after `CHECKED_OUT` or `REPLACED`) is rejected/ignored safely and logged. | State-machine test: replay `YES` after `ON_SHIFT` / `REPLACED` -> no backward transition. |
| 10 | Two acceptances at once (concurrency) | F11, N05 | `SELECT ... FOR UPDATE` on `shift_slots` ensures only 1 transaction commits acceptance; loser gets `409`/conflict and `OFFER_ALREADY_FILLED`. | Parallel integration test: 2 concurrent `accept` calls -> 1 `ACCEPTED`, 1 conflict, 1 new assignment. |
| 11 | Offer reply after expiry | F11 | If `now() > offer.expires_at` or `offer.status != 'SENT'`, mark `EXPIRED` if still `SENT`, reject acceptance, send `OFFER_ALREADY_FILLED` / expired notice. | Integration test: advance clock past `expires_at`, send `1` -> offer `EXPIRED`, slot stays `AT_RISK`. |
| 12 | Outbound send failure | F04, F11 | Failed Meta API response marks `messages.delivery_status = 'FAILED'`, retries boundedly for jobs, and surfaces failed-notification indicator on Supervisor Home. | Adapter mock test returning `500`/network error -> job retries, failure recorded. |
| 13 | Night shift crossing midnight (e.g., `22:00`–`06:00 IST`) | F02, F07, F15 | Store `start_at` and `end_at` as UTC `TIMESTAMPTZ`; date attribution uses shift start date in `Asia/Kolkata` (`shift_date`), never naive `end_time < start_time`. | Unit + CSV import test for `22:00`–`06:00` IST slot crossing midnight UTC and IST. |
| 14 | Roster edited after prompt sent | F02, F04 | Cancelling/changing an already-`PROMPTED` assignment cancels old assignment (`CANCELLED`), cancels pending reminder/timer jobs, and logs audit event. | Integration test: prompt sent -> owner edits roster -> old reminder job skipped/cancelled. |
| 15 | No eligible replacement | F10, F11 | Ranking returns `[]` + filter summary; supervisor marks slot `UNFILLED` (`alert_owner = true`); owner morning view highlights `UNFILLED` critically. | API test: all guards ineligible -> candidate list empty -> slot marks `UNFILLED` + owner alert created. |
| 16 | Supervisor offline at shift time | F07, F08 | Slot becomes `AT_RISK` at `T+15`; `OWNER` can step in from Owner Morning View, or supervisor resolves later on End-of-Day Exceptions with mandatory reason. | Integration test: owner confirms/resolves `AT_RISK` slot when supervisor absent. |
| 17 | Correction after month lock | F15 | Direct edits to locked assignments return `409 Conflict`; owner creates an `adjustments` record (`delta_verified_shifts`, `reason`) logged in `attendance_events`. | Integration test: lock month -> PATCH assignment fails `409` -> POST adjustment succeeds. |

---

## 8. Non-Functional Requirements & Verified Meta WhatsApp Constraints

### 8.1 Non-Functional Requirements
All numeric targets below are `[SUGGESTED]` and currently **untested**.

| ID | Quality | Target `[SUGGESTED]` | Measurement Conditions | Verification Test |
|---|---|---|---|---|
| **N01** | Speed (Supervisor Home) | 95 of 100 loads `< 3 s` | 500 guards, 50 sites, mid-tier Android, browser throttled to Slow/Regular 4G | Synthetic load + Lighthouse/Playwright throttled 4G benchmark (100 runs) |
| **N02** | Ranking Speed | 95 of 100 candidate lists `< 2 s` | 500 guards in DB under concurrent morning load | `k6`/scripted benchmark hitting `GET /candidates` 100 times |
| **N03** | Timers | `AT_RISK` set within `60 s` of due time | Background job worker polling DB `jobs` table | Automated integration test advancing due timestamp and measuring worker pickup lag |
| **N04** | Idempotency | Same inbound message delivered 5x produces 1 state change | Webhook endpoint under duplicate delivery | Automated test firing 5 identical payloads concurrently and sequentially |
| **N05** | Concurrency | 2 simultaneous offer acceptances: 1 accepted, 1 conflict, 1 audit row | PostgreSQL `READ COMMITTED` with `FOR UPDATE` row lock | `Promise.all` test firing 2 simultaneous acceptances on same slot |
| **N06** | Reliability | Failed audit write rolls back the parent state change | `markPresent` / `acceptOffer` transaction | Fault-injection test throwing error on `attendance_events` insert and asserting rollback |
| **N07** | Privacy (Isolation) | Agency A can never read Agency B; supervisor cannot read unassigned sites | Every authenticated endpoint | Negative API integration suite testing cross-tenant and unassigned-site IDs |
| **N08** | Security | Webhook HMAC-SHA256 verified; secrets only in `.env`; phone numbers masked in logs | Express middleware + Pino logger | Test invalid signature (`401`); grep logs for raw 10-digit phones (must match `******1234`) |
| **N09** | Usability | `Mark present` in `<= 2 taps` from Home; usable at `360px` width; status never by colour alone | Mobile Chrome devtools `360x800` | Manual + Playwright viewport audit checking tap count, overflow, and text/icon badges |
| **N10** | Recovery | Daily automated backup and `>= 1` rehearsed restore | Managed PostgreSQL `pg_dump` / snapshot | Rehearse restore into clean DB and verify row counts + audit checksums |
| **N11** | Auditability | Application DB user cannot `UPDATE` or `DELETE` `attendance_events` | Postgres `REVOKE UPDATE, DELETE` on app role | Integration test attempting `UPDATE attendance_events` as app role -> expects permission denied |
| **N12** | Maintainability | Every state transition defined in one module (`stateMachine`) with tests | Pure domain transition table | Unit test suite covering every valid and invalid `(state, event)` pair |
| **N13** | Message Economy | Count outbound messages per shift and keep total minimal | Telemetry counter on `messages` table | Report `AVG(outbound_messages) / shift_slot` in simulator runs |
| **N14** | Data Retention | Retention, consent, and deletion rules `[OPEN]` | Indian DPDP Act 2023 & DPDP Rules 2025 | `[OPEN]` Verify retention/erasure duties before storing real guard PII in production |

### 8.2 Verified Meta WhatsApp Business Platform Constraints
*Verified on **30 December 2026** via web search against Meta WhatsApp Business Platform documentation (`https://developers.facebook.com/docs/whatsapp/cloud-api/`, `https://developers.facebook.com/docs/whatsapp/pricing`).*

1. **24-Hour Customer Service Window:** Opens/resets when a guard sends a message to the agency's WhatsApp business number. Inside this open 24-hour window, non-template free-form `service` replies are permitted.
2. **Approved Templates Outside 24 Hours:** Business-initiated messages outside an active 24-hour window **must** use Meta pre-approved `template` messages (e.g., `Utility` category). Because a shift prompt (`T-120`) or replacement offer often goes to a guard who has not messaged in the past 24 hours, `SHIFT_PROMPT`, `REPLACEMENT_OFFER`, and `CHECKOUT_PROMPT` must be approved Utility templates.
3. **Mandatory Opt-In:** Meta policies strictly require explicit user opt-in stating the business name and message types before initiating WhatsApp messages. Guard onboarding must record proof of opt-in.
4. **Billing Rules Effective 1 October 2026:**
   - Per-message pricing applies based on delivered message category and recipient country (India).
   - **Utility templates** sent both outside and *inside* an active 24-hour customer service window are billed per message at standard utility rates.
   - Free-form **`service` messages** inside the 24-hour window remain free up to **1,000 free service messages per month per business phone number**, after which additional service messages are billed at the market utility rate (and require an active payment method on the Meta Messaging account).
5. **Indian Data Protection Context (`N14` `[OPEN]`):** *Verified on **30 December 2026** via MeitY updates (`https://www.meity.gov.in`):* DPDP Rules, 2025 use a phased timeline (Stage 2 Consent Manager framework effective Nov 13, 2026; Stage 3 core Data Fiduciary obligations including notices, consent, security safeguards, retention/erasure effective May 13, 2027). Legal review of Pehra's guard PII retention vs immutable audit logs is `[OPEN]` before any real agency pilot.

---

## 9. User Journeys

### 9.1 Normal Journey (End-to-End Morning Cover)
1. Owner imports a week's roster CSV (`F02`); `shift_slots` (`OPEN`) and `assignments` (`SCHEDULED`) are created.
2. At `T-120` (4:00 AM for a 6:00 AM shift), scheduler sends `SHIFT_PROMPT` to Guard A (`F04`).
3. Guard A replies `2` (LEAVE) then `1` (Tabiyat) (`F05`, `F06`). Guard A's assignment moves `LEAVE_REPORTED`; slot moves `AT_RISK`.
4. At 5:40 AM, Supervisor opens mobile-web Home (`F08`), sees 1 red `AT_RISK` card, taps `Find replacement` (`F10`).
5. System displays ranked eligible guards with "why this rank" reasons. Supervisor taps `Send offer` on Guard B (`F11`).
6. Guard B replies `1` within 2 minutes (`F11`). Guard A's assignment closes as `REPLACED`; Guard B gets a new `CONFIRMED` assignment; slot moves `COVERED` (still unverified).
7. At 6:08 AM, Guard B arrives at the gate. Supervisor taps `Mark present` (`F09`, 2 taps from Home). Assignment becomes `ON_SHIFT` (`VERIFIED`), audit event written (`F12`).
8. At 2:00 PM, Guard B replies `1` to `CHECKOUT_PROMPT` (`F13`); supervisor verifies check-out (`CHECKED_OUT`, `CLOSED`).
9. At month-end, Owner reviews zero open exceptions (`F14`), exports reconciliation CSV (`F15`), and locks the month (`F15`).

### 9.2 Recovery Journeys (Failure & Edge Paths)
1. **Recovery A — Signed Out / Forbidden (`401`/`403`):** Supervisor taps `Mark present` after session expiry (`401`) or attempts to load an unassigned site (`403`). Request is rejected before touching DB; UI preserves current screen context, prompts re-login on `401` or shows "Not assigned to this site" on `403`, and saves nothing.
2. **Recovery B — Lost Reply After Successful Save:** Supervisor taps `Mark present`, PostgreSQL commits `ON_SHIFT` + `attendance_events`, then mobile 4G drops before the `200 OK` HTTP response reaches the browser. Browser retries with the same `X-Request-Id` (or supervisor reloads Home). Server detects existing `request_id` / current `ON_SHIFT` state, avoids duplicate audit/error, and returns the saved `ON_SHIFT` card cleanly.
3. **Recovery C — Database / Audit Write Failure:** Supervisor taps `Mark present`; assignment row update runs, then `attendance_events` insert fails (constraint/DB error). Transaction rolls back completely (`N06`). API returns `500`, UI shows explicit "Save failed — attendance NOT recorded. Tap to retry." banner, and the slot stays `AT_RISK`.
4. **Recovery D — No Eligible Replacement Guard:** At 5:45 AM a guard is `AT_RISK`, supervisor opens `Find replacement`, and all off-shift guards are either banned from that site, expired on armed licence, or over weekly hours. List renders empty state explaining why filters excluded guards + `Mark Unfilled & Alert Owner` button. Slot becomes `UNFILLED`, Owner receives urgent alert on Morning View, and exception remains visible for manual owner staffing or SLA attribution.

---

## 10. Assumptions & Open Questions

### Key Assumptions (`[ASSUMPTION: verify]`)
- **A01:** Target agencies (150–500 guards) actually maintain a small daily off-shift/spare pool (`5–15%`) willing to take last-minute cover.
- **A02:** Supervisors carry an Android phone with working 4G data and mobile Chrome at 5:40 AM.
- **A03:** Guards have WhatsApp installed on their own or a shared household phone and have given opt-in.
- **A04:** Locality-level coordinates (neighbourhood/pin centroid) are accurate enough for distance ranking without GPS tracking.

### Open Questions (Owner Assigned)

| ID | Open Question | Owner | Why It Matters |
|---|---|---|---|
| **OQ-01** | Do 150–500 guard agencies use a spare bench or pull overtime guards from ending shifts? | Harshit Shukla (Week 0 interviews) | Determines whether `F10` hard filters exclude near-ending shifts or allow double-shift overtime |
| **OQ-02** | Which first prompt time (`T-120` vs `T-90` vs evening-before for 6 AM shifts) works best without annoying sleeping guards? | Harshit Shukla (Week 0 interviews) | Validates `Q1` default (`T-120`) |
| **OQ-03** | Will supervisors actually open mobile web at 5:40 AM, or do they demand WhatsApp-only supervisor confirmations too? | Harshit Shukla (Week 0 interviews) | Tests make-or-break persona risk |
| **OQ-04** | Exact statutory overtime and minimum rest-gap hours under Indian Labour Codes / PSARA | Harshit Shukla | Sets default limits in `F10` hard filters |
| **OQ-05** | Exact retention window and deletion workflow when a guard leaves an agency under DPDP Act 2023 vs immutable audit history (`N14`) | Harshit Shukla | Required before any real agency pilot stores guard phone numbers |
| **OQ-06** | Exact Meta WABA template approval wording and per-message India utility budget for a 300-guard pilot | Harshit Shukla | Required before switching from `F17` simulator to Meta Cloud API |

---

## 11. Functional Requirements Traceability Matrix

| FR | Priority | Screen / Interface | API Endpoint | Core Tables | Primary Verification Test |
|---|---|---|---|---|---|
| **F01** | Must | Owner: Sites, Guards, Profiles | `POST/PATCH /api/sites`, `/api/guards` | `sites`, `guards`, `guard_site_eligibility`, `attendance_events` | CRUD + ban/expired-licence rejection (`422`) |
| **F02** | Must | Owner: Roster Grid / CSV Import | `POST /api/rosters/import`, `/api/slots` | `shift_slots`, `assignments`, `jobs`, `attendance_events` | Atomic CSV reject on single bad row + overnight shift test |
| **F03** | Must | Sign-In | `POST /api/auth/login`, auth middleware | `users`, `agencies`, `supervisor_sites` | Cross-tenant `403` & unassigned-site `403` suite |
| **F04** | Must | Background Scheduler + WhatsApp | Scheduler worker → `WhatsAppAdapter` | `jobs`, `assignments`, `messages`, `attendance_events` | Concurrent worker single-send test + outbound failure retry |
| **F05** | Must | Guard WhatsApp / Simulator | `POST /api/webhooks/whatsapp`, `/api/dev/simulator/inbound` | `messages`, `assignments`, `attendance_events` | Signature `401`, Hinglish parser, 5x duplicate idempotency |
| **F06** | Must | Guard WhatsApp / Simulator | `POST /api/webhooks/whatsapp` | `leaves`, `assignments`, `shift_slots`, `attendance_events` | Leave reason `1/2/3` + `AT_RISK` transition test |
| **F07** | Must | Background Scheduler | Scheduler worker (`T-10`, `T+15`) | `jobs`, `assignments`, `shift_slots`, `attendance_events` | `YES`-but-no-show `AT_RISK` transition within 60s (`N03`) |
| **F08** | Must | Supervisor Home (Mobile Web) | `GET /api/supervisor/today` | `shift_slots`, `assignments`, `sites`, `guards` | Scoped counts, `360px` layout, error-state never shows `0` |
| **F09** | Must | Supervisor Home (`Mark present`) | `POST /api/assignments/:id/confirm` | `assignments`, `shift_slots`, `attendance_events` | Only path to `ON_SHIFT`; audit-failure rollback (`N06`) |
| **F10** | Must | Supervisor Replacement Ranking | `GET /api/slots/:id/candidates` | `guards`, `guard_site_eligibility`, `leaves`, `assignments` | Hard-filter exclusions + deterministic score + `<2s` (`N02`) |
| **F11** | Must | Supervisor Replacement + WhatsApp | `POST /api/slots/:id/offers` + webhook | `offers`, `assignments`, `shift_slots`, `messages`, `attendance_events` | Concurrent double-accept `409` (`N05`) + expiry + active-offer `409` |
| **F12** | Must | All Audit Timelines | Written internally by all mutating endpoints | `attendance_events` | App role `UPDATE`/`DELETE` permission denied (`N11`) |
| **F13** | Must | Guard WhatsApp + Supervisor Home | `POST /api/webhooks/whatsapp`, `POST /api/assignments/:id/checkout` | `assignments`, `shift_slots`, `attendance_events` | Guard checkout without `ON_SHIFT` flagged, not `CHECKED_OUT` |
| **F14** | Must | Supervisor & Owner Exceptions | `GET /api/exceptions`, `POST /api/exceptions/:id/resolve` | `assignments`, `attendance_events` | Mandatory reason `422` + locked-month `409` |
| **F15** | Must | Owner Reconciliation & Lock | `GET /api/reconciliation.csv`, `POST /api/months/:ym/lock`, `POST /api/adjustments` | `month_locks`, `adjustments`, `assignments`, `shift_slots`, `attendance_events` | CSV totals parity + post-lock edit `409` + adjustment audit |
| **F17** | Must | Local Dev Simulator UI/API | `POST /api/dev/simulator/inbound`, `GET /api/dev/simulator/outbox` | `messages`, `assignments`, `offers` | Disabled (`404`) when `NODE_ENV=production` |
| **F16** | Should | Owner Client SLA Report | `GET /api/reports/sla` | `shift_slots`, `assignments`, `offers` | Owner-only `403` check + filled/unfilled SLA math |
| **F18** | Should | Owner Guard & Site Profiles | `GET /api/guards/:id`, `GET /api/sites/:id` | `guards`, `sites`, `attendance_events` | Scoped profile history + `404` on cross-tenant ID |
| **F19** | Could | Owner Reliability Leaderboard | `GET /api/reports/leaderboard` | `guards`, `assignments`, `leaves` | Approved `LEAVE_REPORTED` excluded from penalty |
| **F20** | Could | Owner Roster Grid | `PATCH /api/assignments/:id/reassign` | `assignments`, `guard_site_eligibility` | Invalid/banned drag rejected `422` |
