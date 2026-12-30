# Agent & Contributor Instructions — Pehra

> Mandatory operating rules for any AI coding assistant or contributor working in this repository.

---

## 1. Mandatory Read Order (Before Proposing or Writing Anything)
1. [AI_CONTEXT.md](./AI_CONTEXT.md) — Current scope, settled vs proposed choices, and active milestone.
2. [docs/DECISIONS.md](./docs/DECISIONS.md) — Immutable decision log (`D01`–`D10`).
3. [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — Personas, FR/NFR contracts, edge cases, and Won't-Have boundaries.
4. [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — State machine, DB schema, atomic transactions, and API contracts.
5. [docs/BEST_PRACTICES.md](./docs/BEST_PRACTICES.md) — Validation, tenant scoping, audit atomicity, PII masking, and tests.
6. [docs/PROGRESS.md](./docs/PROGRESS.md) — What is actually verified vs untested right now.

---

## 2. Core Project Rule (Non-Negotiable)

> **Never let a guard message or a ranking score mark attendance; only an authorised supervisor action can.**

- A guard WhatsApp `1` (`YES`) may only transition an assignment to `CONFIRMED` (`verification = UNVERIFIED`).
- Only an authenticated `SUPERVISOR` (for an assigned site in `supervisor_sites`) or `OWNER` override (with mandatory `reason`) may transition an assignment to `ON_SHIFT` (`D01`).
- Every state change must append a row to `attendance_events` inside the same database transaction (`N06`, `N11`).

---

## 3. Working Rules & Safety Guardrails

1. **Inspect before editing:** Read the relevant owner doc and target source files before modifying anything. Do not assume unprinted behaviour or invent file paths/symbols.
2. **Flag conflicts immediately:** If a user prompt or ticket conflicts with [REQUIREMENTS.md](./docs/REQUIREMENTS.md), [DECISIONS.md](./docs/DECISIONS.md), or [ARCHITECTURE.md](./docs/ARCHITECTURE.md), **stop and report the conflict before writing code**.
3. **Propose a plan before substantial edits:** For multi-file changes, schema edits, or new endpoints, present the file list, state transitions affected, and test plan first.
4. **Ask before adding packages or changing scope:** Never install new npm/system dependencies or expand scope without explicit owner approval (`Harshit Shukla`).
5. **Preserve unrelated work:** Do not refactor, reformat, or delete unrelated files or documentation.
6. **Never commit secrets or real guard data:** No `.env`, API tokens, Meta `WHATSAPP_ACCESS_TOKEN`, real guard names, phone numbers, or agency CSVs in git. Phone numbers in logs/fixtures must use synthetic test numbers or masked output (`+91******3210`).
7. **Git safety:** Never run `git push --force`, `git reset --hard`, or delete files/branches without explicit permission. Never rewrite `docs/DECISIONS.md` history — supersede old entries instead.
8. **No invented build/test commands:** Only run or cite scripts/commands actually present in `package.json` or verified in this repo. Today, **no build or test commands exist** (documentation-only milestone).
9. **Truthful change reporting:** Every handoff/report must list:
   - Exact files changed
   - Exact checks/commands run and observed output
   - What remains **untested** or unverified

---

## 4. Scope Conflict Example (How to Handle It)

**Scenario:** A prompt asks: *"Add live GPS geofencing check-in for guards, or compute guard overtime rupees and PF/ESI deductions in the month-end export."*

**Required Agent Behaviour:**
1. **Stop before implementing.**
2. **Cite the exact conflict:**
   - Live GPS tracking and payroll/PF/ESI math are explicitly **Won't-Have / Never in scope** in [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md#1-scope-constraints--exclusions) and `D03` in [docs/DECISIONS.md](./docs/DECISIONS.md#d03--exclude-payroll-disbursement-and-pfesi-math).
   - Distance ranking uses static stored locality coordinates only, and month-end reconciliation outputs shift counts/hours only (`F15`).
3. **Ask the user:** Confirm whether they intentionally want to amend `REQUIREMENTS.md` and supersede `D03` before writing any code, or keep the existing V1 boundary.
