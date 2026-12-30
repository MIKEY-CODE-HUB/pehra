# Best Practices — Pehra

> Owner file for implementation standards: validation, RBAC, tenant scoping, transactions, idempotency, timezones, error payloads, PII-safe logging, naming, testing, and git workflow.
> See [ARCHITECTURE.md](./ARCHITECTURE.md) for schema/endpoints and [AGENTS.md](../AGENTS.md) for AI/contributor rules.

---

## 1. Server-Side Validation & Authorisation
- Validate every HTTP request body, query param, path param, and CSV import row with a strict schema (e.g., Zod `[SUGGESTED]`) at the HTTP boundary **before** calling any service.
- Reject unknown/extra fields or blank mandatory `reason` strings with `422 Unprocessable Entity`.
- Never trust client-supplied `agency_id`, `user_id`, `role`, or `actor_id` in request bodies; always read them from the verified server session/JWT (`req.user`).
- Enforce role guards explicitly on every route (`requireRole('OWNER')` vs `requireRole('SUPERVISOR', 'OWNER')`).
- Never mark `ON_SHIFT` from a webhook handler, cron job, or ranking endpoint (`BR-01`).

## 2. Mandatory Tenant & Site Scoping in Every Query
- Every operational SQL `SELECT`, `INSERT`, `UPDATE` must include `agency_id = $agencyId` in the `WHERE` clause (or `JOIN`), even when querying by primary key `id`.
- For `SUPERVISOR` callers, every site/slot/assignment query must additionally verify `site_id IN (SELECT site_id FROM supervisor_sites WHERE user_id = $userId AND agency_id = $agencyId)`.
- Return `403` when a supervisor requests an unassigned site within their own agency, and `404` or `403` consistently when accessing cross-tenant IDs (never leak record existence across tenants).

## 3. Transactions & Audit Atomicity (`N06`, `N11`)
- Every domain mutation (`confirmAttendance`, `acceptOffer`, `createOffer`, `resolveException`, `lockMonth`, `createAdjustment`) must execute inside a single PostgreSQL `withTransaction(async (client) => ...)` helper.
- Lock the parent `shift_slots` row (`SELECT ... FOR UPDATE`) before mutating slot/assignment/offer status to prevent concurrent race conditions.
- Insert into `attendance_events` inside the **same** transaction. If the audit insert throws, do not catch and swallow it — let `withTransaction` run `ROLLBACK`.
- The application database role (`pehra_app`) must hold only `SELECT, INSERT` on `attendance_events` (`REVOKE UPDATE, DELETE`). Never use superuser credentials in `.env`.

## 4. Idempotency & Retry Safety (`N04`, `N05`)
- **Inbound WhatsApp webhooks:** Insert `messages` with `ON CONFLICT (provider_message_id) DO NOTHING` (or catch unique violation `23505`). If already processed, return `200 OK` without mutating shift state or sending duplicate replies.
- **Browser/API mutations:** Mutating endpoints (`confirm`, `offers`, `checkout`, `resolve`, `lock`) require an `X-Request-Id` (`UUID`) header. Store `request_id` on `attendance_events` with `UNIQUE(agency_id, request_id)`; on duplicate retry, return the saved result instead of creating a second audit row or spurious `409`.
- **Outbound jobs:** Claim `jobs` rows with `UPDATE ... WHERE id IN (SELECT id ... FOR UPDATE SKIP LOCKED)` so overlapping scheduler ticks never double-send prompts.

## 5. Timezone Handling (UTC Storage, `Asia/Kolkata` Display)
- Store **all** timestamps in PostgreSQL as `TIMESTAMPTZ` in UTC. Never store naive `TIMESTAMP` without timezone or local-time strings.
- Store `shift_date` as an explicit `DATE` computed in `Asia/Kolkata` (`IST`, `UTC+05:30`) from `start_at` so overnight shifts (`22:00`–`06:00 IST`) stay attributed to the shift's starting operational day.
- Format all UI dates, shift windows, and WhatsApp message `{start}`/`{end}`/`{expiry}` strings explicitly in `Asia/Kolkata` (`HH:mm` / `DD MMM YYYY`).
- Compare `end_at > start_at` using full UTC instants; never assume `end_hour > start_hour` within the same calendar date.

## 6. Standard JSON Error Format
All non-2xx API responses use one consistent shape so the frontend never guesses field names:
```json
{
  "error": {
    "code": "MONTH_LOCKED",
    "message": "April 2026 is locked. Create an adjustment entry instead.",
    "details": []
  }
}
```
- Map domain errors cleanly: `401` (`UNAUTHENTICATED`), `403` (`FORBIDDEN`), `404` (`NOT_FOUND`), `409` (`CONFLICT` / `STATE_TRANSITION_REJECTED` / `MONTH_LOCKED` / `OFFER_ACTIVE`), `422` (`VALIDATION_ERROR`), `500` (`INTERNAL_ERROR` — never expose raw SQL or stack traces to clients).

## 7. PII-Safe Logging (`N08`)
- Use structured JSON logging (`pino` `[SUGGESTED]`) with `requestId`, `agencyId`, `userId`, `route`, `statusCode`, and `durationMs`.
- **Never log:** raw 10-digit/E.164 phone numbers, armed licence numbers, password hashes, JWTs, `WHATSAPP_ACCESS_TOKEN`, or raw WhatsApp message bodies in production logs.
- Mask phone numbers via a single utility (`maskPhone("+919876543210") -> "+91******3210"`) before any log output.

## 8. Naming Conventions
- **Database tables & columns:** `snake_case`, plural table names (`shift_slots`, `attendance_events`).
- **TypeScript code:** `camelCase` variables/functions, `PascalCase` types/components, `SCREAMING_SNAKE_CASE` state and template constants (`ON_SHIFT`, `AT_RISK`, `SHIFT_PROMPT`).
- **Files:** Domain modules `kebab-case.ts` (`state-machine.ts`, `replacement-engine.ts`), React components `PascalCase.tsx` (`SupervisorHome.tsx`).

## 9. Testing Rules
- **Pure domain unit tests (`domain/`):** Test 100% of state-machine transitions (valid and invalid), Hinglish reply parser cases, and deterministic replacement ranking tie-breakers without database mocks.
- **Integration tests against real PostgreSQL:** Never mock SQL transactions for concurrency (`N05`), audit rollback (`N06`), tenant isolation (`N07`), `REVOKE UPDATE, DELETE` (`N11`), or duplicate webhooks (`N04`).
- **Regression rule:** Every bug found in simulator or field testing gets a failing automated test before the fix is merged.

## 10. Git Workflow
- Keep `main` clean and deployable; never commit `.env`, API secrets, `node_modules`, build output, or real guard CSVs/phone numbers.
- Small, focused commits with imperative subjects (`Add state machine transition guard`, `Enforce site scoping on supervisor today`).
- Run tests and typecheck before committing application code, and never rewrite or force-push shared history (`git push --force` forbidden).
