# Decisions Log — Pehra

> Owner file for product and architecture decisions (`D01`–`D10`).
> **Immutability rule:** Superseded decisions are never deleted; mark `Status: Superseded by DXX` and add the new entry below.
> **Status rule:** Only decisions explicitly confirmed in the project brief or approved via Q1–Q6 defaults are `Accepted`; all engineering proposals are `Proposed` until validated in code/field.

---

### D01 — Supervisor Confirmation Is the Sole Source of Truth
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (`[CONFIRMED]`)
- **Context:** Guards may reply `YES` on WhatsApp and still fail to reach the post (`YES`-but-no-show), or share phones, or lack mobile data.
- **Options:** (1) Guard WhatsApp `YES` sets `ON_SHIFT`; (2) GPS/selfie check-in; (3) Guard WhatsApp is advisory (`CONFIRMED`) and only an authorised supervisor/owner action sets `ON_SHIFT`.
- **Choice:** Option 3 — only an authorised supervisor (or owner override with reason) transitions an assignment to `ON_SHIFT`.
- **Drawback:** Supervisors become a single point of failure; if a supervisor resists opening the mobile web app or covers up a no-show, unverified/false records still occur.
- **Review Trigger:** Week 0 agency interviews show supervisors universally refuse mobile-web confirmation and demand an alternative verification mechanism.

---

### D02 — WhatsApp-Only Guard Flow, Simulator First, Meta Cloud API Second
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (`[CONFIRMED]`, Q3 & Q4 defaults)
- **Context:** Guards use low-end or shared Android phones with low literacy and will not install a dedicated app. Meta WABA business verification and template approval take time and cost money per message (Oct 1, 2026 billing rules).
- **Options:** (1) Native guard Android app; (2) Meta Cloud API from day 1; (3) Numbered Roman-Hinglish WhatsApp flow built behind `WhatsAppAdapter`, starting with Local Simulator (`F17`) and adding Meta Cloud API second.
- **Choice:** Option 3 — `WhatsAppAdapter` with local simulator first (`F17`), Meta Cloud API (`MetaCloudAdapter`) second.
- **Drawback:** Simulator hides real-world Meta template rejections, WABA rate limits, and 24-hour customer service window billing friction until integration stage.
- **Review Trigger:** First agency pilot is ready for live deployment or Meta Business Verification stalls beyond 2 weeks (may trigger BSP fallback).

---

### D03 — Exclude Payroll Disbursement and PF/ESI Math
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (`[CONFIRMED]`)
- **Context:** Agencies argue over attendance counts at month-end, which creates temptation to build full payroll calculation and statutory PF/ESI deductions.
- **Options:** (1) Full payroll + PF/ESI engine; (2) Attendance reconciliation (shifts/hours + verification counts) and CSV export only.
- **Choice:** Option 2 — month-end reconciliation counts and hours only; zero money, wage, PF, or ESI calculations.
- **Drawback:** Agencies still need Excel or separate payroll software to turn exported shift counts into bank payouts, lowering stickiness if they want an all-in-one HRMS.
- **Review Trigger:** Never in V1; revisit only after multiple paying agencies run stable reconciliation cycles and explicitly demand statutory payroll integration.

---

### D04 — Separate Slot, Assignment, Offer, and Verification Entities
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Proposed` (`[SUGGESTED]`)
- **Context:** Combining slot, guard duty, and offer state into one flat status breaks when a guard gets replaced (old guard needs `REPLACED` history while slot becomes `COVERED` by a new guard) or when two offers are tracked.
- **Options:** (1) Single `shift` status enum; (2) Separate `shift_slots`, `assignments` (partial unique active assignment), `offers`, and `verification` field.
- **Choice:** Option 2 — four distinct state dimensions (see [ARCHITECTURE.md](./ARCHITECTURE.md#4-state-machine-section-25)).
- **Drawback:** More tables, joins, and state-transition checks to write and maintain in a 1-month V1.
- **Review Trigger:** Implementation complexity delays Week 2 core loop past schedule (unlikely — separating them prevents major replacement bugs).

---

### D05 — Configurable Shift Prompt Lead Time (Default `T-120`, Reminder `T-30`)
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (Q1 default approved)
- **Context:** An initial `T-30` prompt leaves almost no time before shift start (`T-0`) and `AT_RISK` (`T+15`) to find and travel-ready a replacement guard.
- **Options:** (1) Fixed `T-30` prompt; (2) Configurable per site, defaulting to `T-120` first prompt with `T-30` reminder.
- **Choice:** Option 2 — per-site configurable `prompt_lead_minutes` defaulting to `120`, with a `T-30` reminder if still `PROMPTED`.
- **Drawback:** For 6:00 AM shifts, `T-120` sends WhatsApp prompts at 4:00 AM, which sleeping guards may ignore or silence.
- **Review Trigger:** Week 0 interviews reveal agencies prefer evening-before prompts (e.g., `20:00 IST` / `T-600`) for 6:00 AM shifts.

---

### D06 — Sequential One-at-a-Time Replacement Offers (3-Minute Expiry)
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (Q2 default approved)
- **Context:** Broadcasting a replacement offer to 5 guards at once causes awkward situations when multiple guards accept or start travelling before cancellation arrives.
- **Options:** (1) Broadcast to top 3–5 guards simultaneously; (2) One offer at a time, 3-minute (`180s`) expiry, supervisor picks target guard.
- **Choice:** Option 2 — sequential one-at-a-time offers with `3 min` expiry (`UNIQUE (shift_slot_id) WHERE status = 'SENT'`).
- **Drawback:** If 5 guards ignore or time out sequentially, 15 minutes pass before offer #6 even goes out, threatening the 20-minute `AT_RISK -> accepted` target.
- **Review Trigger:** Simulator or pilot data shows median replacement time exceeds 20 minutes due to sequential 3-minute timeouts (would revisit controlled 2-guard batching or 90s expiry).

---

### D07 — React + Vite, Node + Express, PostgreSQL, Plain SQL (`pg`)
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (Phase 1 implementation baseline)
- **Context:** Solo developer has ~1 month for V1, a low hosting budget, and must understand and explain all code, especially atomic locking and audit integrity.
- **Options:** (1) React + Vite + Node/Express + PostgreSQL (`pg`); (2) Next.js + Prisma; (3) Django + React.
- **Choice:** Option 1 (see [TECH_STACK.md](./TECH_STACK.md) matrices).
- **Drawback:** Requires hand-writing auth, validation schemas, SQL migrations, and CRUD routes compared to Django's built-in admin.
- **Review Trigger:** Week 1 setup or CRUD boilerplate consumes `> 40%` of V1 build time, or throttled 4G benchmark fails `N01` (`< 3s`).

---

### D08 — PostgreSQL-Backed `jobs` Table Scheduler
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Proposed` (`[SUGGESTED]`)
- **Context:** Pehra needs scheduled timers (`T-120`, `T-30`, `T-10`, `T+15`, 3-min offer expiry, check-out prompt) without adding operational cost or failure modes.
- **Options:** (1) Redis + BullMQ; (2) PostgreSQL `jobs` table polled every 15s using `FOR UPDATE SKIP LOCKED`; (3) External serverless cron triggers.
- **Choice:** Option 2 — DB-backed `jobs` table inside the same PostgreSQL database.
- **Drawback:** Polling adds up to 15s latency and couples job polling load to the primary database; requires a non-sleeping process host.
- **Review Trigger:** Job volume exceeds 500/minute or DB CPU exceeds 70% from polling.

---

### D09 — Deterministic Weighted Replacement Ranking (No AI/ML)
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Proposed` (`[SUGGESTED]`)
- **Context:** Supervisors need transparent reasons why a replacement guard is ranked #1 (`"95% reliable, 3.2 km away"`) with zero black-box ML or live GPS.
- **Options:** (1) AI/ML ranking model; (2) Pure alphabetical/distance sort; (3) Hard filters + deterministic `0–100` weighted score (30 reliability, 25 distance via locality, 20 site familiarity, 15 shift affinity, 10 cost band) with neutral `0.5` for new guards.
- **Choice:** Option 3 — deterministic SQL/domain scoring.
- **Drawback:** Weights (`30/25/20/15/10`) are unvalidated guesses and the formula itself is easy for competitors to copy.
- **Review Trigger:** Agency interviews or pilot overrides show supervisors consistently skip #1 due to a missing factor (e.g., language/client preference) or flawed weighting.

---

### D10 — Manual Refresh + 30-Second Polling (No WebSockets in V1)
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Proposed` (`[SUGGESTED]`)
- **Context:** Supervisor Home shows urgent `AT_RISK` cards and active 3-minute replacement offers. Real-time WebSockets add connection state, auth handshakes, and reconnect complexity on flaky mobile 4G.
- **Options:** (1) WebSockets / Server-Sent Events; (2) Manual `Refresh` button + automatic 30-second background polling (`GET /api/supervisor/today`) while tab is visible.
- **Choice:** Option 2 — manual `Refresh` + 30s polling (plus immediate refetch after any supervisor action).
- **Drawback (Explicit Delay Stated):** Allows up to **30 seconds of staleness** on an urgent `AT_RISK` or offer-acceptance screen between automatic polls if the supervisor does not tap `Refresh` (e.g., a guard accepts via WhatsApp at `t=0s`, and the Supervisor Home still displays `Offer pending` for up to 30 seconds).
- **Review Trigger:** Pilot supervisors complain about missing immediate offer acceptances or calling a guard who already accepted within that 30-second window.

---

### D11 — Two-Tap `Mark Present` Allows Default Audit Reason Across All Pre-Shift States
- **Date:** 30 December 2026
- **Owner:** Harshit Shukla
- **Status:** `Accepted` (Phase 0 contradiction fix)
- **Context:** `ARCHITECTURE.md` §4.2 previously required a user-supplied reason for `SCHEDULED -> ON_SHIFT`, which contradicted `N09` (`Mark present` in `<= 2` taps) when a guard had not replied yet or arrived directly at the post.
- **Options:** (1) Force supervisor to type a reason whenever assignment is `SCHEDULED`; (2) Allow optional `reason` on `PRESENT` across `SCHEDULED`, `PROMPTED`, `CONFIRMED`, `NO_REPLY`, and `AT_RISK` (recording a default `"Supervisor confirmed presence"` audit reason when omitted), while keeping `reason` mandatory on `NO_SHOW` and exception overrides.
- **Choice:** Option 2 — keep `Mark present` at `<= 2` taps for every non-terminal pre-shift state while still recording a complete audit row.
- **Drawback:** Supervisors can tap `Mark present` on a `SCHEDULED` guard without explaining why the guard skipped WhatsApp confirmation.
- **Review Trigger:** Audit reviews show supervisors abusing 2-tap `Mark present` on `SCHEDULED` shifts to bypass WhatsApp prompts.
