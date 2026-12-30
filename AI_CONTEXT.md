# AI Context — Pehra

> Fast-orientation brief for any AI session or developer opening this repository. Keep concise; link to owner docs instead of duplicating detail.
> **Last verified against D01** (`30 December 2026`).

---

## 1. Goal
Build **Pehra**, an attendance-recovery and verification SaaS for small-to-mid Indian security-guard agencies (150–500 guards). Its single job is filling an `AT_RISK` / no-show post fast (`AT_RISK -> accepted replacement`, target 20 minutes — **not** physical arrival at the post) and maintaining an immutable, supervisor-verified attendance trail for month-end reconciliation ([README.md](./README.md), [REQUIREMENTS.md](./docs/REQUIREMENTS.md)).

## 2. Users
- **Guard:** Basic/shared Android; WhatsApp-only numbered Roman-Hinglish replies (`F04`–`F06`, `F11`, `F13`).
- **Supervisor:** Mobile web (`360px`+) at 5:40 AM; **make-or-break user** and sole truth source for `ON_SHIFT` (`F08`–`F10`, `D01`).
- **Agency Owner:** Desktop + mobile; manages setup/rosters, exceptions, month-end reconciliation CSV + lock, and client SLA reports (`F01`, `F02`, `F15`, `F16`).
- **Facility Manager (Client):** No V1 login; receives owner-controlled SLA export only ([REQUIREMENTS.md](./docs/REQUIREMENTS.md#2-personas-section-21)).

## 3. Settled vs Proposed Choices
- **Settled (`Accepted` in [DECISIONS.md](./docs/DECISIONS.md)):**
  - `D01`: Supervisor confirmation is the sole path to `ON_SHIFT` (guard `YES` = `CONFIRMED` only).
  - `D02`: WhatsApp-only guard flow (`Roman Hinglish`), local simulator (`F17`) first, Meta Cloud API second.
  - `D03`: Zero payroll disbursement, wage math, or PF/ESI calculations.
  - `D05`: Configurable shift prompt lead time (default `T-120`, reminder `T-30`).
  - `D06`: One-at-a-time replacement offers, `3 min` expiry, supervisor selects guard.
- **Proposed (`Proposed` / `[SUGGESTED]`, unvalidated):**
  - `D04`: Separate `shift_slots`, `assignments`, `offers`, and `verification` state model ([ARCHITECTURE.md](./docs/ARCHITECTURE.md#4-state-machine-section-25)).
  - `D07`: React 19 + Vite 8, Node.js 26 + Express 5, PostgreSQL 19, plain SQL (`pg`) ([TECH_STACK.md](./docs/TECH_STACK.md)).
  - `D08`: PostgreSQL `jobs` table scheduler (`FOR UPDATE SKIP LOCKED`).
  - `D09`: Deterministic `0–100` replacement ranking (`30/25/20/15/10` weights, no AI/ML).
  - `D10`: Manual refresh + 30s polling (allows up to 30s staleness on urgent screens).

## 4. Top Uncertainties (`[ASSUMPTION: verify]` / `[OPEN]`)
1. **Zero field validation today:** 0 agency interviews, 0 code, 0 tests as of `30 December 2026`.
2. **Week 0 access & adoption (`OQ-01`–`OQ-03`):** Do agencies have spare guards, will supervisors open mobile web at 5:40 AM, and will owners tolerate an immutable trail?
3. **Legal & Meta constraints (`OQ-04`–`OQ-06`):** Overtime/rest caps, India DPDP Act 2023 retention vs immutable audit logs (`N14`), and Meta WABA template approvals + Oct 1, 2026 per-message billing.
4. **Deployment host (`TECH_STACK.md` Layer 11 `[OPEN]`):** Non-sleeping Linux VPS/PaaS + managed PostgreSQL not yet chosen.

## 5. Current Task & Strict Exclusions
- **Current Milestone:** Planning foundation complete (documentation only). Next action is **Week 0 Interview #1** ([ROADMAP.md](./docs/ROADMAP.md#3-week-0--field-discovery-mandatory-before-treating-as-main-project), [PROGRESS.md](./docs/PROGRESS.md)).
- **Strict Exclusions (Never Build in V1):** Payroll/salary math, PF/ESI, native apps, live GPS tracking, selfie/biometric checks, client login, AI ranking, live chat.

## 6. Files to Read
1. [AGENTS.md](./AGENTS.md) — Rules & non-negotiable `ON_SHIFT` guardrail
2. [docs/DECISIONS.md](./docs/DECISIONS.md) — `D01`–`D10`
3. [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — FRs, NFRs, edge cases, traceability
4. [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — State machine, 15-table schema, APIs
5. [docs/TECH_STACK.md](./docs/TECH_STACK.md) — Stack matrices & deferrals
6. [docs/BEST_PRACTICES.md](./docs/BEST_PRACTICES.md) — SQL, scoping, idempotency, logging
7. [docs/ROADMAP.md](./docs/ROADMAP.md) & [docs/PROGRESS.md](./docs/PROGRESS.md) — Plan, kill risks, current state
