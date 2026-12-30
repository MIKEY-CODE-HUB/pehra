# Roadmap & Reality Check — Pehra

> Owner file for V1 definition of done, demo script, Week 0 discovery, 4-week solo build plan, cut order, failure risks, excellence bar, and project verdict.
> **Current status (30 December 2026):** Foundation + 2 core slices implemented (`F01` partial, `F03` partial, `F08` partial, `F09` partial, `F12` partial) with `16` server tests and `3` client SSR tests passing. **Zero agency interviews (`0/3` Week 0);** `F02`, WhatsApp flow (`F04`–`F07`, `F17`), replacement engine (`F10`–`F11`), and reconciliation/SLA reports (`F13`–`F16`, `F18`–`F20`) are not started.

---

## 1. V1 Definition of Done

V1 is **done** only when all of the following work end-to-end against PostgreSQL and the local simulator (`F17`), with automated tests passing for `N03`–`N08` and `N11`:
1. A supervisor signs into mobile web (`360px`), opens Supervisor Home, and sees an `AT_RISK` post for an assigned site (`F03`, `F07`, `F08`).
2. The supervisor opens ranked eligible replacement guards with reasons, sends an offer (`F10`, `F11`), and a guard accepts via WhatsApp/simulator (`F05`, `F11`).
3. Concurrent duplicate acceptances or expired replies fail safely without double-assigning (`N05`).
4. The supervisor taps `Mark present` (`<= 2` taps), transitioning the replacement assignment to `ON_SHIFT` (`VERIFIED`) with an immutable audit entry (`F09`, `F12`, `N06`, `N11`).
5. End-of-day exception review (`F14`) and month-end reconciliation CSV + month lock (`F15`) show the replaced shift, verified shift, and full audit history with zero money math (`D03`).

---

## 2. One-Minute Demo Script (`60 Seconds`)

1. **`0:00–0:10` Context:** Open Owner Morning View / Roster (`F02`) and Supervisor Home (`360px` mobile viewport, `F08`) side-by-side with Local Simulator (`F17`). Show a 6:00 AM post where Guard A reported `2` (Leave) or missed `T+15` → red `AT_RISK` card appears.
2. **`0:10–0:25` Ranked Cover:** Tap `Find replacement` (`F10`). Point to hard filters (armed licence / ban excluded) and deterministic "why this rank" reasons. Tap `Send offer` on Guard B (`F11`).
3. **`0:25–0:40` Guard Acceptance + Concurrency Truth:** In Simulator, Guard B replies `1`. Show Guard A's assignment becoming `REPLACED`, Guard B becoming `CONFIRMED`, and the slot moving `COVERED` — while pointing out that Guard B is **still `UNVERIFIED`** (not `ON_SHIFT`). Trigger a simultaneous duplicate `1` to prove `OFFER_ALREADY_FILLED` / conflict handling (`N05`).
4. **`0:40–0:52` Source of Truth:** On Supervisor Home, tap `Mark present` (`F09`). Assignment turns `ON_SHIFT` (`VERIFIED`). Open Audit Trail (`F12`) showing `who`, `what`, `old`, `new`, `timestamp`.
5. **`0:52–1:00` Month-End Record:** Open Month-End Reconciliation (`F15`), export CSV (shift counts/hours only, zero payroll math), click `Lock Month`, and try editing a past row to show `409 Conflict` + `Add Adjustment`.

---

## 3. Week 0 — Field Discovery (Mandatory Before Treating as Main Project)

**Status:** **UNFINISHED (0 of 3 completed as of 30 December 2026).** Do not mark complete without dated interview notes in [PROGRESS.md](./PROGRESS.md).

**Task:** Talk to **at least 3 real Indian security-guard agency owners or site supervisors** (in person, phone, or warm intro) and record *facts*, not hypothetical feature wishes:
1. How many guards and sites do they run, and how big is their daily off-shift spare pool? (`OQ-01`)
2. Walk through their *last* 6:00 AM no-show: what time did they find out, who did they call, and how many minutes did it take?
3. What time should the first shift prompt go out without waking sleeping guards or being ignored? (`OQ-02`)
4. Show a wireframe/mockup of the 5:40 AM Supervisor Home on a phone: will supervisors tap `Mark present` on a mobile web page, or do they reject anything outside WhatsApp? (`OQ-03`)
5. How do they resolve month-end attendance disputes with guards and clients today?

---

## 4. Weeks 1–4 Solo Developer Build Plan (1 Month V1)

| Week | Deliverables | Verification Gate |
|---|---|---|
| **Week 1: Core Schema, Auth & State Machine** | Repo setup, Postgres migrations (15 tables + `REVOKE UPDATE, DELETE` on `attendance_events`), pure `domain/state-machine.ts`, auth + RBAC + tenant scoping (`F03`), Master Data & CSV roster import (`F01`, `F02`). | Unit tests for 100% state-machine transitions (`N12`), CSV atomic rejection test, cross-tenant `403` + `REVOKE` integration tests (`N07`, `N11`). |
| **Week 2: Scheduler, Simulator & Guard Flow** | DB `jobs` worker (`D08`), `WhatsAppAdapter` + `LocalSimulatorAdapter` (`F17`), Hinglish parser (`F05`), leave flow (`F06`), `T-120`/`T-30`/`T-10`/`T+15` timers (`F04`, `F07`), idempotent webhook handling (`N04`). | Integration tests: 5x duplicate webhook (`N04`), shared-phone disambiguation, `T+15` `YES`-but-no-show -> `AT_RISK` (`N03`), production `404` for simulator. |
| **Week 3: Replacement Engine, Concurrency & Mobile Supervisor UI** | Hard filters + deterministic ranking (`F10`), sequential offer + atomic acceptance (`F11`), Supervisor Home (`360px`, all 4 states), `Mark present` (`F09`), Replacement Ranking screen, EOD Exceptions (`F14`). | Concurrent double-accept `Promise.all` test (`N05`), audit rollback test (`N06`), `< 2s` ranking benchmark (`N02`), `< 3s` throttled 4G home test (`N01`). |
| **Week 4: Reconciliation, SLA Fallback, Hardening & Meta Adapter** | Check-out flow (`F13`), Month-End Reconciliation CSV + `month_locks` + `adjustments` (`F15`), `MetaCloudAdapter` webhook HMAC & templates (if WABA ready), rehearsed `pg_dump` restore (`N10`), Should/Could items only if ahead. | Full 1-minute demo script passed against Postgres + Simulator; phone-mask log check (`N08`); backup restore check (`N10`). |

### Explicit Cut Order When Running Late
1. **Cut 1st:** `F20` (Roster grid drag-and-drop — plain form/CSV works).
2. **Cut 2nd:** `F19` (Reliability leaderboard — nice-to-have, risky with sparse data).
3. **Cut 3rd:** `F18` (Full guard/site profile pages — minimal read-only modal or CSV suffices).
4. **Cut 4th:** `F16` (Formatted Client SLA report — fallback to raw CSV export from `F15` queries).
5. **NEVER CUT:** `F09` (Supervisor `ON_SHIFT` confirmation), `F11` (Atomic replacement acceptance), `F12` (Immutable audit trail), `F03` (Tenant/site isolation), `F15` (Month-end reconciliation & lock).

---

## 5. What Will Actually Kill This (Ranked 1–9)

1. **Field access:** A student developer with zero security-industry contacts cannot observe real 5:40 AM shift handovers or run a pilot.
2. **Sales discomfort:** Cold-walking into local agency offices or calling agency owners feels uncomfortable, so Week 0 interviews get procrastinated indefinitely.
3. **Small agencies with no bench:** If a 150-guard agency has zero spare off-shift guards, a replacement ranker returns an empty list every morning and adds zero value.
4. **Supervisor resistance:** Supervisors are the make-or-break users; if Pehra slows them down at 5:40 AM or exposes their own attendance shortcuts, they sabotage adoption.
5. **Owner opacity:** Agency owners who profit from billing clients for unverified/ghost shifts do not actually want an immutable audit trail.
6. **WhatsApp / Meta platform risk:** Unverified businesses face template rejections, explicit opt-in compliance burdens, per-message utility billing (Oct 1, 2026 rules), and WABA rate/quality limits.
7. **Bad setup data:** Entering 150–500 guards, localities, site eligibility, and armed licence expiries stalls onboarding; stale rosters break prompt accuracy within days.
8. **Legal exposure from attendance data:** Storing guard phone numbers, absence reasons, and locked audit histories creates obligations under India's DPDP Act 2023 (`N14` `[OPEN]`) and labour-inspection scrutiny.
9. **Payroll liability if disbursement is ever touched:** Expanding into rupee wages, overtime pay math, PF, or ESI turns software bugs into statutory and wage-theft liability (`D03` forbids this).

**Bottom line:** The idea is not the bottleneck; access and execution are.

---

## 6. What 11/10 Actually Looks Like (No Idea Alone Scores It)

An engineering repo or clever state machine alone **never** makes an 11/10 project. The actual bar is:
- `8/10` solid engineering execution (clean domain boundaries, atomic SQL concurrency, real tests)
- **+ 3 paying agencies** running live shifts (not favours from friends)
- **+ 1 real field metric** measured over weeks in production
- **+ 1 deep technical write-up** (e.g., PostgreSQL row-locking, state-machine invariants, and idempotent webhook processing under flaky 4G)
- **+ 1 crisp live demo**
- **+ Honest framing:** Position Pehra truthfully as a **"field-validated operations tool"** (or portfolio engineering build if unvalidated), **never** hype it as a funded "startup".

### Résumé Bullet Templates (Placeholders Only — Never Invent Real Numbers)
- `Built an attendance-recovery workflow and deterministic replacement ranker for security agencies, cutting median AT_RISK-to-accepted cover time from {baseline} to {measured} across {N} sites.`
- `Prevented double-booked replacement shifts under concurrent WhatsApp replies using PostgreSQL row locks (FOR UPDATE) and idempotent webhook deduplication across {N} shifts.`
- `Eliminated post-month attendance disputes by implementing an append-only SQL audit trail (REVOKE UPDATE, DELETE) and locked monthly reconciliation exports for {N} guards.`

---

## 7. One-Line Verdict

**Pehra deserves to be Harshit's main project ONLY if he gets at least one real security-guard agency or supervisor to walk through or pilot it during Week 0; otherwise, treat it strictly as a fallback-grade systems-engineering portfolio build.**
