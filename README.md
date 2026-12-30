# Pehra

**Status:** Foundation + 2 core slices implemented (`F01` partial, `F03` partial, `F08` partial, `F09` partial, `F12` partial) with `16` server tests and `3` client SSR tests passing. WhatsApp flow, replacement ranking, and reports are **not started**. *(Zero agency interviews conducted as of 30 December 2026.)*

## What Pehra Is
Pehra is a shift-attendance recovery and verification tool for small-to-mid Indian security-guard agencies (150–500 guards) `[CONFIRMED]`. Its one job is to get an at-risk or no-show post filled fast and leave an attendance record nobody can quietly rewrite `[CONFIRMED]` — where guards reply to numbered WhatsApp prompts as convenience, only an authorised supervisor sets `ON_SHIFT`, and the target "20 minutes" measures `AT_RISK` to an accepted replacement (not physical arrival at the post). Month-end outputs cover attendance reconciliation counts/hours and client SLA reporting, with zero payroll disbursement or PF/ESI math `[CONFIRMED]`.

## Problem Statement
Agency supervisors currently use phone calls, WhatsApp messages and paper registers `[ASSUMPTION: verify]` to keep posts staffed. When a guard does not appear, they scramble for a replacement and later dispute attendance. We want a recorded, supervisor-verified path from no-show to filled post. We will check it by measuring minutes from `AT_RISK` to accepted replacement, and disputed shifts per month.

## Users
- **Guard:** Replies via numbered Roman-Hinglish WhatsApp messages only (no app install).
- **Supervisor:** Make-or-break mobile-web user at 5:40 AM who confirms `ON_SHIFT`, triggers ranked replacements, and reviews exceptions.
- **Agency Owner:** Desktop + phone user managing rosters, exceptions, locked month-end reconciliation exports, and client SLA reports.
- **Facility Manager (Client):** No V1 login; receives owner-controlled SLA reports only.

*(Detailed persona traits, devices, and harsh adoption risks live in [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md#2-personas-section-21).)*

## One Critical Fact Still to Verify
We have conducted **zero field interviews** so far: we do not yet know whether 150–500 guard agencies consistently maintain a spare off-shift bench to rank (`OQ-01`) or whether field supervisors will open a mobile web app at 5:40 AM (`OQ-03`).

## Documentation Index

| Document | Purpose |
|---|---|
| [AI_CONTEXT.md](./AI_CONTEXT.md) | Short orientation brief: goal, settled vs proposed choices, exclusions, read order |
| [AGENTS.md](./AGENTS.md) | Rules for AI assistants and contributors, including the `ON_SHIFT` truth rule |
| [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) | Personas, adoption drivers/risks, WhatsApp templates, F01–F20, N01–N14, edge cases, journeys, traceability |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Topology, state machine, replacement engine, UI states, 15-table schema, transactions, API contracts |
| [docs/TECH_STACK.md](./docs/TECH_STACK.md) | 12-layer stack table, alternatives, weighted matrices with sensitivity check, deferrals |
| [docs/BEST_PRACTICES.md](./docs/BEST_PRACTICES.md) | Validation, tenant scoping, SQL transactions, idempotency, timezones, PII-safe logging, git rules |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | Architecture and product decision log (`D01`–`D10`) |
| [docs/ROADMAP.md](./docs/ROADMAP.md) | V1 DoD, 60-second demo script, Week 0 discovery, 4-week plan, cut order, kill risks, verdict |
| [docs/PROGRESS.md](./docs/PROGRESS.md) | Dated status ledger, evidence, untested items, open questions, smallest next action |

## Verified Local Setup

```bash
cp .env.example .env
createdb -h 127.0.0.1 pehra_dev
createdb -h 127.0.0.1 pehra_test

cd server && npm install && npm run migrate && npm run seed
npm test && npm run lint && npm run format:check
npm run dev

# In a second terminal:
cd client && npm install
npm test && npm run lint && npm run format:check && npm run build
npm run dev
```

### Implemented vs Planned Features
- **Partial (`F01`, `F03`, `F08`, `F09`, `F12`):** Session sign-in + CSRF + rate limit, owner site/guard/eligibility CRUD (no master-data audit rows yet), supervisor assigned-site today view (manual refresh only, `AT_RISK` first, midnight-crossing night shifts), 2-tap `Mark present` (`ON_SHIFT`/`COVERED`/`VERIFIED`) with DB-enforced append-only `attendance_events` trigger and `X-Request-Id` idempotency.
- **Not started:** `F02`, `F04`–`F07`, `F10`–`F11`, `F13`–`F20` (rosters, WhatsApp/simulator, replacement ranking, check-out, exceptions, reconciliation, client SLA).
