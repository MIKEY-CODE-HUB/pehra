import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedPhase3Data } from '../src/db/seed.js';
import { createLoginLimiter } from '../src/auth/rate-limit.js';
import { transitionAssignment } from '../src/domain/state-machine.js';

async function resetTables(pool) {
  await pool.query(`
    TRUNCATE TABLE
      attendance_events,
      assignments,
      shift_slots,
      guard_site_eligibility,
      supervisor_sites,
      guards,
      sites,
      users,
      agencies,
      user_sessions
    CASCADE
  `);
}

async function signIn(app, email, password) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return { agent, csrfToken: res.body.csrfToken, user: res.body.user };
}

describe('Phase 3: Supervisor Today + Mark Present + Audit Trail', () => {
  let pool;
  let app;
  let limiter;
  let ids;

  const supEmail =
    process.env.SEED_SUPERVISOR_EMAIL || 'supervisor@pehra.local';
  const supPass = process.env.SEED_SUPERVISOR_PASSWORD || 'PehraSup123!';

  beforeAll(async () => {
    pool = getPool();
    await runMigrations(pool);
    limiter = createLoginLimiter({ maxAttempts: 5, windowMs: 60_000 });
    app = createApp({ pool, loginLimiter: limiter });
  });

  beforeEach(async () => {
    limiter.clearAll();
    await resetTables(pool);
    ids = await seedPhase3Data(pool);
  });

  afterAll(async () => {
    await closePool();
  });

  it('shows today counts, puts AT_RISK first, and includes night shift crossing midnight', async () => {
    const { agent } = await signIn(app, supEmail, supPass);
    const res = await agent.get(`/api/supervisor/today?date=${ids.today}`);

    expect(res.status).toBe(200);
    expect(res.body.counts).toEqual({
      present: 0,
      confirmed: 1,
      pending: 1,
      atRisk: 1,
    });
    expect(res.body.slots).toHaveLength(3);
    expect(res.body.slots[0].assignmentStatus).toBe('AT_RISK');

    const night = res.body.slots.find(
      (s) => s.assignmentId === ids.nightShift.assignmentId
    );
    expect(night).toBeTruthy();
    expect(night.shiftBucket).toBe('NIGHT');
    expect(night.crossesMidnight).toBe(true);
    expect(night.startTimeIst).toBe('22:00');
    expect(night.endTimeIst).toBe('06:00');
  });

  it('marks AT_RISK, CONFIRMED, and SCHEDULED assignments ON_SHIFT and records audit trail', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);

    const targets = [
      ids.atRiskShift.assignmentId,
      ids.confirmedShift.assignmentId,
      ids.nightShift.assignmentId,
    ];

    for (const assignmentId of targets) {
      const res = await agent
        .post(`/api/assignments/${assignmentId}/confirm`)
        .set('X-CSRF-Token', csrfToken)
        .set('X-Request-Id', crypto.randomUUID())
        .send({ action: 'PRESENT' });

      expect(res.status).toBe(200);
      expect(res.body.assignment.status).toBe('ON_SHIFT');
      expect(res.body.assignment.verification).toBe('VERIFIED');
      expect(res.body.slot.status).toBe('COVERED');
      expect(res.body.auditEvent.newState).toBe('ON_SHIFT');
      expect(res.body.auditEvent.actorId).toBe(ids.supervisorAId);
    }

    const todayRes = await agent.get(`/api/supervisor/today?date=${ids.today}`);
    expect(todayRes.body.counts).toEqual({
      present: 3,
      confirmed: 0,
      pending: 0,
      atRisk: 0,
    });
  });

  it('is repeatable: re-running seedPhase3Data restores AT_RISK, CONFIRMED, SCHEDULED demo state', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);

    // Confirm the AT_RISK assignment
    const confirmRes = await agent
      .post(`/api/assignments/${ids.atRiskShift.assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', crypto.randomUUID())
      .send({ action: 'PRESENT' });
    expect(confirmRes.status).toBe(200);

    const afterConfirm = await agent.get(
      `/api/supervisor/today?date=${ids.today}`
    );
    expect(afterConfirm.body.counts).toEqual({
      present: 1,
      confirmed: 1,
      pending: 1,
      atRisk: 0,
    });

    // Re-running seed restores the demo starting counts cleanly
    await seedPhase3Data(pool);

    const afterReseed = await agent.get(
      `/api/supervisor/today?date=${ids.today}`
    );
    expect(afterReseed.body.counts).toEqual({
      present: 0,
      confirmed: 1,
      pending: 1,
      atRisk: 1,
    });
    expect(afterReseed.body.slots[0].assignmentStatus).toBe('AT_RISK');
  });

  it('blocks supervisor from unassigned site (403) and blocks other agency (404)', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);

    const unassignedToday = await agent.get(
      `/api/supervisor/today?date=${ids.today}&siteId=${ids.site2Id}`
    );
    expect(unassignedToday.status).toBe(403);

    const unassignedConfirm = await agent
      .post(`/api/assignments/${ids.unassignedSiteShift.assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', crypto.randomUUID())
      .send({ action: 'PRESENT' });
    expect(unassignedConfirm.status).toBe(403);

    const otherAgencyConfirm = await agent
      .post(`/api/assignments/${ids.agencyBShift.assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', crypto.randomUUID())
      .send({ action: 'PRESENT' });
    expect(otherAgencyConfirm.status).toBe(404);

    const { rows } = await pool.query(
      'SELECT status FROM assignments WHERE id = $1',
      [ids.agencyBShift.assignmentId]
    );
    expect(rows[0].status).toBe('AT_RISK');
  });

  it('rejects unlisted transitions with 409', async () => {
    expect(() =>
      transitionAssignment('CHECKED_OUT', 'SUPERVISOR_MARK_PRESENT')
    ).toThrow(/Invalid transition/);

    const { agent, csrfToken } = await signIn(app, supEmail, supPass);
    const assignmentId = ids.atRiskShift.assignmentId;

    const first = await agent
      .post(`/api/assignments/${assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', crypto.randomUUID())
      .send({ action: 'PRESENT' });
    expect(first.status).toBe(200);

    const second = await agent
      .post(`/api/assignments/${assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', crypto.randomUUID())
      .send({ action: 'PRESENT' });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('STATE_TRANSITION_REJECTED');
  });

  it('handles two simultaneous confirm requests: one 200, one 409, one audit row', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);
    const assignmentId = ids.atRiskShift.assignmentId;

    const [r1, r2] = await Promise.all([
      agent
        .post(`/api/assignments/${assignmentId}/confirm`)
        .set('X-CSRF-Token', csrfToken)
        .set('X-Request-Id', crypto.randomUUID())
        .send({ action: 'PRESENT' }),
      agent
        .post(`/api/assignments/${assignmentId}/confirm`)
        .set('X-CSRF-Token', csrfToken)
        .set('X-Request-Id', crypto.randomUUID())
        .send({ action: 'PRESENT' }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const { rows: auditRows } = await pool.query(
      `SELECT COUNT(*)::int AS c FROM attendance_events WHERE entity_id = $1`,
      [assignmentId]
    );
    expect(auditRows[0].c).toBe(1);
  });

  it('rolls back assignment and slot when DB forces an audit insert failure', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);
    const assignmentId = ids.atRiskShift.assignmentId;

    await pool.query(`
      CREATE OR REPLACE FUNCTION test_fail_audit_insert()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'Simulated DB audit failure';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await pool.query(`
      CREATE TRIGGER trg_test_fail_audit
        BEFORE INSERT ON attendance_events
        FOR EACH ROW
        EXECUTE FUNCTION test_fail_audit_insert();
    `);

    try {
      const res = await agent
        .post(`/api/assignments/${assignmentId}/confirm`)
        .set('X-CSRF-Token', csrfToken)
        .set('X-Request-Id', crypto.randomUUID())
        .send({ action: 'PRESENT' });

      expect(res.status).toBe(500);

      const { rows: assignRows } = await pool.query(
        'SELECT status, verification FROM assignments WHERE id = $1',
        [assignmentId]
      );
      expect(assignRows[0]).toEqual({
        status: 'AT_RISK',
        verification: 'UNVERIFIED',
      });

      const { rows: slotRows } = await pool.query(
        'SELECT status FROM shift_slots WHERE id = $1',
        [ids.atRiskShift.slotId]
      );
      expect(slotRows[0].status).toBe('AT_RISK');
    } finally {
      await pool.query(
        `DROP TRIGGER IF EXISTS trg_test_fail_audit ON attendance_events;`
      );
      await pool.query(`DROP FUNCTION IF EXISTS test_fail_audit_insert();`);
    }
  });

  it('treats repeated request with same X-Request-Id idempotently including auditEvent', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);
    const assignmentId = ids.atRiskShift.assignmentId;
    const reqId = crypto.randomUUID();

    const first = await agent
      .post(`/api/assignments/${assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', reqId)
      .send({ action: 'PRESENT' });
    expect(first.status).toBe(200);
    expect(first.body.auditEvent).toBeTruthy();

    const retry = await agent
      .post(`/api/assignments/${assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', reqId)
      .send({ action: 'PRESENT' });
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(first.body);

    const { rows: auditRows } = await pool.query(
      `SELECT COUNT(*)::int AS c FROM attendance_events WHERE entity_id = $1`,
      [assignmentId]
    );
    expect(auditRows[0].c).toBe(1);
  });

  it('rejects UPDATE and DELETE on attendance_events at the database layer', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);
    const assignmentId = ids.atRiskShift.assignmentId;

    const res = await agent
      .post(`/api/assignments/${assignmentId}/confirm`)
      .set('X-CSRF-Token', csrfToken)
      .set('X-Request-Id', crypto.randomUUID())
      .send({ action: 'PRESENT' });
    expect(res.status).toBe(200);

    await expect(
      pool.query(`UPDATE attendance_events SET reason = 'tampered'`)
    ).rejects.toThrow(/append-only/);

    await expect(pool.query(`DELETE FROM attendance_events`)).rejects.toThrow(
      /append-only/
    );
  });
});
