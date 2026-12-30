# Progress Log — Pehra

> Chronological ledger of completed work, observed evidence, untested items, open questions, and next actions.
> **Current truth (30 December 2026):** Foundation + 2 core slices (`Sites & Guards`, `Supervisor Today + Mark Present`) implemented with PostgreSQL + automated tests (`18` server, `3` client). **Zero agency interviews conducted (`0/3`). Interactive 360px browser clicks & screenshots remain untested (no built-in browser tool).**

---

## 2026-12-30 — Demo-Readiness Hardening

### Completed
- **Root-cause fix & repeatable seed:** Diagnosed `present: 1, atRisk: 0` on `pehra_dev` (`Morning-Gate` had already been transitioned to `ON_SHIFT` during an earlier walkthrough via `walkthrough-2722`, and `seed.js` previously returned early without resetting seeded slot/assignment states). Updated [seed.js](../server/src/db/seed.js) to restore seeded demo slots (`AT_RISK`, `CONFIRMED`, `SCHEDULED`) idempotently on every run without touching `pehra_dev` without owner approval.
- **Transactional master-data auditing (`F01` + `F12`):** Added [004_audit_metadata.sql](../server/migrations/004_audit_metadata.sql) (`metadata_json` on `attendance_events`) and [audit.js](../server/src/db/audit.js); updated [sites.js](../server/src/http/routes/sites.js) and [guards.js](../server/src/http/routes/guards.js) so every create, edit, deactivate, and eligibility/ban update writes an `attendance_events` row inside the same SQL transaction (`SITE_CREATED`, `SITE_UPDATED`, `SITE_DEACTIVATED`, `GUARD_CREATED`, `GUARD_UPDATED`, `GUARD_DEACTIVATED`, `ELIGIBILITY_UPDATED`).
- **Exact idempotent replay with `auditEvent`:** Updated [attendance.js](../server/src/services/attendance.js) to pre-allocate `id` (`nextval`) and `occurred_at` before inserting into `attendance_events`, storing `{ assignment, slot, auditEvent }` in `response_snapshot_json` so retries with the same `X-Request-Id` return the exact first JSON response.
- **Removed `testHooks`:** Removed `testHooks` from [app.js](../server/src/app.js), [supervisor.js](../server/src/http/routes/supervisor.js), and [attendance.js](../server/src/services/attendance.js). Rollback tests now force real PostgreSQL failures in `pehra_test` via temporary `BEFORE INSERT` triggers on `attendance_events`.

### Evidence
- `server`: `3` test files, `18/18` tests passed (`supervisor-today.test.js` 9/9, `sites-guards.test.js` 8/8, `health.test.js` 1/1), `eslint .` passed, `prettier --check .` passed.
- `client`: `1` test file, `3/3` SSR tests passed (`smoke.test.jsx`), `eslint .` passed, `prettier --check .` passed, `vite build` passed.
- `git ls-files` confirmed `.env`, `node_modules`, and `dist` are not tracked.

### Untested
- **Interactive 360px browser walkthrough & screenshots:** Untested (no built-in browser tool available in environment).

---

## 2026-12-30 — Phase 1–3 Implementation (Foundation, Sites/Guards, Supervisor Today & Mark Present)

### Completed (and Partial Feature Status)
- **Foundation:** `server/` (Express 5 + `pg` + Zod + `express-session` + `connect-pg-simple` + `bcryptjs`), `client/` (React 19 + Vite 8 + React Router), numbered SQL migrations (`001`–`003`), separate `pehra_dev` and `pehra_test` PostgreSQL DBs, ESLint + Prettier configs, `GET /health` DB check (`D07` marked `Accepted`).
- **F01 (partial):** Owner creates, edits, lists, and deactivates sites and guards, and sets site eligibility / client bans with server-side Indian phone validation (`+91`), non-past armed licence date checks, shared-phone non-blocking warnings, draft preservation on error, and 360px layout. *Partial because master-data edits do not yet write `attendance_events` audit rows.*
- **F03 (partial):** Seeded owner & supervisor login with `bcryptjs` hashes from env vars, PostgreSQL server-side sessions (`httpOnly`, `sameSite=lax`), per-session `X-CSRF-Token` validation, in-memory login rate-limiter (`429` after 5 failures), role checks, and supervisor site scoping. *Partial because supervisor-to-site assignment has no UI yet (seeded only).*
- **F08 (partial):** Supervisor Today view (`GET /api/supervisor/today`) showing `Present`, `Confirmed`, `Pending`, `At-Risk` counts (never `0` on error — shows `--` + Retry), `AT_RISK` cards pinned first, `Asia/Kolkata` formatting including night shifts crossing midnight, and `Call` + `Mark present`. *Partial because refresh is manual only (no 30s auto-polling `D10` yet) and `Find replacement` is not built.*
- **F09 (partial):** `POST /api/assignments/:id/confirm` (`<= 2` taps in UI) transitions `SCHEDULED`/`PROMPTED`/`CONFIRMED`/`NO_REPLY`/`AT_RISK` to `ON_SHIFT` (`VERIFIED`) and slot to `COVERED` inside one transaction (`409` on unlisted transitions or concurrent double-confirm). *Partial because `Mark No-Show` / reject UI/endpoint is not built yet.*
- **F12 (partial):** Append-only `attendance_events` table protected by PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`prevent_attendance_events_mutation`), `X-Request-Id` idempotent replay (`response_snapshot_json`), rollback on audit failure, and `GET /api/assignments/:id/audit`. *Partial because only attendance confirmation writes audit rows so far.*
- **Not started:** `F02` (Roster CSV/grid), `F04`–`F07` (WhatsApp prompts/parser/leave/timers), `F10`–`F11` (Replacement ranking & offers), `F13`–`F20` (Check-out, EOD exceptions, Reconciliation/Lock, SLA, Simulator, Profiles, Leaderboard, Drag-and-drop).

### Evidence
- Migrations & runner: [server/migrations/001_foundation.sql](../server/migrations/001_foundation.sql), [002_sites_guards.sql](../server/migrations/002_sites_guards.sql), [003_shifts_attendance.sql](../server/migrations/003_shifts_attendance.sql), [server/src/db/migrate.js](../server/src/db/migrate.js), [server/src/db/seed.js](../server/src/db/seed.js)
- Backend implementation: [server/src/app.js](../server/src/app.js), [server/src/domain/state-machine.js](../server/src/domain/state-machine.js), [server/src/services/attendance.js](../server/src/services/attendance.js), [server/src/http/routes/auth.js](../server/src/http/routes/auth.js), [sites.js](../server/src/http/routes/sites.js), [guards.js](../server/src/http/routes/guards.js), [supervisor.js](../server/src/http/routes/supervisor.js)
- Frontend implementation: [client/src/App.jsx](../client/src/App.jsx), [LoginPage.jsx](../client/src/pages/LoginPage.jsx), [SitesPage.jsx](../client/src/pages/SitesPage.jsx), [GuardsPage.jsx](../client/src/pages/GuardsPage.jsx), [SupervisorTodayPage.jsx](../client/src/pages/SupervisorTodayPage.jsx)
- Automated verification:
  - `server`: `16/16` tests passed (`health.test.js`, `sites-guards.test.js`, `supervisor-today.test.js`), `eslint .` passed, `prettier --check .` passed.
  - `client`: `3/3` SSR smoke tests passed (`smoke.test.jsx`), `eslint .` passed, `prettier --check .` passed, `vite build` passed.
  - Live HTTP proxy walkthrough (`:5173 -> :3001 -> pehra_dev`): Owner login (`200`), create site (`201`), create guard (`201`), Supervisor login (`200`), today (`200`), mark present (`200 ON_SHIFT VERIFIED`), audit check (`200`, `1` `SUPERVISOR_MARK_PRESENT`).

### Untested
- **Real browser DOM & `360px` visual rendering:** Client tests used React SSR (`renderToStaticMarkup`), not a real browser click session or `360px` viewport check.
- **Zero interviews:** 0 of 3 Week 0 agency/supervisor discovery interviews conducted (`OQ-01`–`OQ-03` unvalidated).
- **Unbuilt & untested specs:** `F02`, `F04`–`F07`, `F10`–`F11`, `F13`–`F20`; NFR scale/4G latency (`N01`–`N03`), webhook idempotency (`N04`), backup/restore (`N10`), DPDP Act 2023 retention (`N14`).

### Smallest Next Action
1. Manually click through `http://localhost:5173` in Chrome DevTools (`360px` mobile width) using the walkthrough steps in chat.
2. Execute Week 0 Interview #1 with a real agency owner or supervisor before building `F02` or WhatsApp/replacement features.

---

## 2026-12-30 — Foundation Documentation Setup

### Completed
- Created the planning repository structure (`pehra/` and `pehra/docs/`) with **documentation only** (no application code, no package installs, no scaffolding).
- Authored all 10 foundation documents covering requirements, architecture, tech stack, engineering standards, decisions, roadmap/risks, progress ledger, agent rules, AI context, and repository overview.
- Verified Meta WhatsApp Business Platform (24-hour window, pre-approved templates, opt-in, Oct 1 2026 per-message billing) and India DPDP Rules 2025 rollout timelines via web documentation checks on `2026-12-30`.

### Evidence (Files Created)
- [README.md](../README.md)
- [AI_CONTEXT.md](../AI_CONTEXT.md)
- [AGENTS.md](../AGENTS.md)
- [docs/REQUIREMENTS.md](./REQUIREMENTS.md)
- [docs/ARCHITECTURE.md](./ARCHITECTURE.md)
- [docs/TECH_STACK.md](./TECH_STACK.md)
- [docs/BEST_PRACTICES.md](./BEST_PRACTICES.md)
- [docs/DECISIONS.md](./DECISIONS.md)
- [docs/ROADMAP.md](./ROADMAP.md)
- [docs/PROGRESS.md](./PROGRESS.md)

### Untested (Everything)
- **Zero interviews:** 0 of 3 Week 0 agency/supervisor discovery interviews conducted (`OQ-01`–`OQ-03` unvalidated).
- **Zero code & zero tests:** State machine (`N12`), Hinglish intent parser (`F05`), replacement ranking weights (`D09`), concurrent double-acceptance locking (`N05`), audit rollback (`N06`), PostgreSQL `REVOKE UPDATE, DELETE` (`N11`), webhook deduplication (`N04`), supervisor home 4G load time (`N01`), ranking latency (`N02`), scheduler lag (`N03`), and backup/restore (`N10`) are all **untested**.
- **Unverified external setup:** Meta Business Verification, WABA template approval, and legal review under Indian labour codes / DPDP Act 2023 (`OQ-04`–`OQ-06`).

### Open Questions & Owners
*(Full list in [REQUIREMENTS.md](./REQUIREMENTS.md#10-assumptions--open-questions); summarized here with owners.)*
1. `OQ-01` Bench size & overtime practice in 150–500 guard agencies — **Owner:** Harshit Shukla
2. `OQ-02` Best initial shift-prompt timing (`T-120` vs evening-before) — **Owner:** Harshit Shukla
3. `OQ-03` Supervisor willingness to use mobile web at 5:40 AM — **Owner:** Harshit Shukla
4. `OQ-04` Statutory overtime & minimum rest-gap hours under Indian law — **Owner:** Harshit Shukla
5. `OQ-05` DPDP Act 2023 / Rules 2025 guard PII retention vs immutable audit logs (`N14`) — **Owner:** Harshit Shukla
6. `OQ-06` Meta WABA template approval wording & India utility message budget — **Owner:** Harshit Shukla
7. Deployment host (`TECH_STACK.md` Layer 11 `[OPEN]`): Non-sleeping VPS/PaaS + managed PostgreSQL selection — **Owner:** Harshit Shukla

### Smallest Next Action
- **Execute Week 0 Interview #1:** Contact or visit 1 local security-guard agency owner or site supervisor, walk through their last 6:00 AM no-show, and verify `OQ-01`, `OQ-02`, and `OQ-03` before starting Week 1 code (per [ROADMAP.md](./ROADMAP.md#7-one-line-verdict)).

### What to Update Afterwards
1. Append dated interview findings (even negative findings) to `docs/PROGRESS.md`.
2. Update `[ASSUMPTION: verify]` and `OQ-01`–`OQ-03` statuses in `docs/REQUIREMENTS.md`.
3. If field findings contradict `D01`, `D05`, `D06`, or `D10`, add superseding entries in `docs/DECISIONS.md` (never delete old entries) and refresh `AI_CONTEXT.md`.
