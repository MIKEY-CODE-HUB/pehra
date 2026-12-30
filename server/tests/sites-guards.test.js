import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedPhase2Data } from '../src/db/seed.js';
import { createLoginLimiter } from '../src/auth/rate-limit.js';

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

describe('Phase 2: Sign-in, Sites, and Guards', () => {
  let pool;
  let app;
  let limiter;
  let ids;

  const ownerEmail = process.env.SEED_OWNER_EMAIL || 'owner@pehra.local';
  const ownerPass = process.env.SEED_OWNER_PASSWORD || 'PehraOwner123!';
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
    ids = await seedPhase2Data(pool);
  });

  afterAll(async () => {
    await closePool();
  });

  it('returns 401 when signed out on protected endpoints', async () => {
    const meRes = await request(app).get('/api/auth/me');
    const sitesRes = await request(app).get('/api/sites');
    const guardsRes = await request(app).get('/api/guards');

    expect(meRes.status).toBe(401);
    expect(sitesRes.status).toBe(401);
    expect(guardsRes.status).toBe(401);
  });

  it('enforces login rate limit after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      const fail = await request(app)
        .post('/api/auth/login')
        .send({ email: ownerEmail, password: 'wrong-password' });
      expect(fail.status).toBe(401);
    }
    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: ownerEmail, password: ownerPass });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('requires valid CSRF token on state-changing requests', async () => {
    const { agent } = await signIn(app, ownerEmail, ownerPass);
    const res = await agent.post('/api/sites').send({
      siteCode: 'SITE-99',
      name: 'No CSRF Site',
    });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('runs owner happy path: sites, guards, shared-phone warning, eligibility/ban, and deactivate keeping history', async () => {
    const { agent, csrfToken } = await signIn(app, ownerEmail, ownerPass);

    // Create site
    const siteCreate = await agent
      .post('/api/sites')
      .set('X-CSRF-Token', csrfToken)
      .send({
        siteCode: 'SITE-03',
        name: 'Tech Park Gate 1',
        address: 'Noida Sector 62',
        requiresArmedLicence: true,
      });
    expect(siteCreate.status).toBe(201);
    const siteId = siteCreate.body.site.id;

    // Edit site
    const siteEdit = await agent
      .patch(`/api/sites/${siteId}`)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Tech Park Main Gate' });
    expect(siteEdit.status).toBe(200);
    expect(siteEdit.body.site.name).toBe('Tech Park Main Gate');

    // Create guard sharing phone with G-101 (+919000000101)
    const guardCreate = await agent
      .post('/api/guards')
      .set('X-CSRF-Token', csrfToken)
      .send({
        guardCode: 'G-104',
        name: 'Deepak Mishra',
        phone: '9000000101',
        locality: 'Noida',
        armedLicenceNo: 'UP-ARM-900',
        armedLicenceExpiry: '2028-12-31',
      });
    expect(guardCreate.status).toBe(201);
    expect(guardCreate.body.guard.phone).toBe('+919000000101');
    expect(guardCreate.body.warnings.length).toBe(1);
    const guardId = guardCreate.body.guard.id;

    // Create unarmed guard omitting optional licence fields
    const unarmedGuardCreate = await agent
      .post('/api/guards')
      .set('X-CSRF-Token', csrfToken)
      .send({
        guardCode: 'G-105',
        name: 'Vikash Sharma',
        phone: '9000000105',
      });
    expect(unarmedGuardCreate.status).toBe(201);
    expect(unarmedGuardCreate.body.guard.armedLicenceExpiry).toBeNull();

    // Set eligibility then ban
    const eligRes = await agent
      .put(`/api/guards/${guardId}/eligibility/${siteId}`)
      .set('X-CSRF-Token', csrfToken)
      .send({
        isEligible: false,
        isBanned: true,
        banReason: 'Client requested transfer',
      });
    expect(eligRes.status).toBe(200);
    expect(eligRes.body.eligibility.isBanned).toBe(true);
    expect(eligRes.body.eligibility.isEligible).toBe(false);

    // Deactivate guard (never hard delete)
    const deactRes = await agent
      .post(`/api/guards/${guardId}/deactivate`)
      .set('X-CSRF-Token', csrfToken);
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.guard.isActive).toBe(false);

    // Edit and deactivate site to verify full audit coverage
    const deactSiteRes = await agent
      .post(`/api/sites/${siteId}/deactivate`)
      .set('X-CSRF-Token', csrfToken);
    expect(deactSiteRes.status).toBe(200);
    expect(deactSiteRes.body.site.isActive).toBe(false);

    // Edit guard before checking audit trail
    const editUnarmed = await agent
      .patch(`/api/guards/${unarmedGuardCreate.body.guard.id}`)
      .set('X-CSRF-Token', csrfToken)
      .send({ locality: 'Malviya Nagar' });
    expect(editUnarmed.status).toBe(200);

    // Verify append-only audit rows exist for site, guard, and eligibility actions
    const { rows: auditEvents } = await pool.query(
      `SELECT entity_type, entity_id, event_type, old_state, new_state, actor_id, metadata_json
       FROM attendance_events
       WHERE agency_id = $1
       ORDER BY id ASC`,
      [ids.agencyAId]
    );
    const eventTypes = auditEvents.map((e) => e.event_type);
    expect(eventTypes).toEqual(
      expect.arrayContaining([
        'SITE_CREATED',
        'SITE_UPDATED',
        'SITE_DEACTIVATED',
        'GUARD_CREATED',
        'GUARD_UPDATED',
        'GUARD_DEACTIVATED',
        'ELIGIBILITY_UPDATED',
      ])
    );
    const banAudit = auditEvents.find(
      (e) => e.event_type === 'ELIGIBILITY_UPDATED'
    );
    expect(banAudit.new_state).toBe('BANNED');
    expect(banAudit.metadata_json.siteId).toBe(siteId);
    expect(banAudit.actor_id).toBe(ids.ownerAId);

    // Active-only list hides deactivated guard, includeInactive keeps history
    const activeList = await agent.get('/api/guards');
    expect(activeList.body.guards.some((g) => g.id === guardId)).toBe(false);

    const historyList = await agent.get('/api/guards?includeInactive=true');
    const found = historyList.body.guards.find((g) => g.id === guardId);
    expect(found).toBeTruthy();
    expect(found.isActive).toBe(false);
    expect(found.eligibility[0].isBanned).toBe(true);
  });

  it('rolls back site, guard, and eligibility writes if audit insert fails', async () => {
    const { agent, csrfToken } = await signIn(app, ownerEmail, ownerPass);

    await pool.query(`
      CREATE OR REPLACE FUNCTION test_fail_master_audit()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'Simulated master-data audit failure';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await pool.query(`
      CREATE TRIGGER trg_test_fail_master_audit
        BEFORE INSERT ON attendance_events
        FOR EACH ROW
        EXECUTE FUNCTION test_fail_master_audit();
    `);

    try {
      const siteAttempt = await agent
        .post('/api/sites')
        .set('X-CSRF-Token', csrfToken)
        .send({ siteCode: 'SITE-ROLLBACK', name: 'Should Rollback' });
      expect(siteAttempt.status).toBe(500);

      const guardAttempt = await agent
        .post('/api/guards')
        .set('X-CSRF-Token', csrfToken)
        .send({
          guardCode: 'G-ROLLBACK',
          name: 'Should Rollback',
          phone: '9876543210',
        });
      expect(guardAttempt.status).toBe(500);

      const eligAttempt = await agent
        .put(`/api/guards/${ids.guardIds[0]}/eligibility/${ids.site2Id}`)
        .set('X-CSRF-Token', csrfToken)
        .send({ isEligible: false, isBanned: true, banReason: 'Test' });
      expect(eligAttempt.status).toBe(500);

      const { rows: sitesCheck } = await pool.query(
        `SELECT 1 FROM sites WHERE site_code = 'SITE-ROLLBACK'`
      );
      const { rows: guardsCheck } = await pool.query(
        `SELECT 1 FROM guards WHERE guard_code = 'G-ROLLBACK'`
      );
      const { rows: eligCheck } = await pool.query(
        `SELECT 1 FROM guard_site_eligibility WHERE guard_id = $1 AND site_id = $2`,
        [ids.guardIds[0], ids.site2Id]
      );
      expect(sitesCheck).toHaveLength(0);
      expect(guardsCheck).toHaveLength(0);
      expect(eligCheck).toHaveLength(0);
    } finally {
      await pool.query(
        `DROP TRIGGER IF EXISTS trg_test_fail_master_audit ON attendance_events;`
      );
      await pool.query(`DROP FUNCTION IF EXISTS test_fail_master_audit();`);
    }
  });

  it('rejects invalid input (missing field, bad phone, past licence) and writes nothing', async () => {
    const { agent, csrfToken } = await signIn(app, ownerEmail, ownerPass);

    const beforeGuards = await pool.query(
      'SELECT COUNT(*)::int AS c FROM guards'
    );
    const beforeSites = await pool.query(
      'SELECT COUNT(*)::int AS c FROM sites'
    );

    const badSite = await agent
      .post('/api/sites')
      .set('X-CSRF-Token', csrfToken)
      .send({ siteCode: '', name: 'Blank Code' });
    expect(badSite.status).toBe(422);

    const badPhone = await agent
      .post('/api/guards')
      .set('X-CSRF-Token', csrfToken)
      .send({ guardCode: 'G-999', name: 'Bad Phone', phone: '12345' });
    expect(badPhone.status).toBe(422);

    const pastLicence = await agent
      .post('/api/guards')
      .set('X-CSRF-Token', csrfToken)
      .send({
        guardCode: 'G-998',
        name: 'Expired Licence',
        phone: '9876543210',
        armedLicenceNo: 'DL-OLD',
        armedLicenceExpiry: '2020-01-01',
      });
    expect(pastLicence.status).toBe(422);

    const afterGuards = await pool.query(
      'SELECT COUNT(*)::int AS c FROM guards'
    );
    const afterSites = await pool.query('SELECT COUNT(*)::int AS c FROM sites');
    expect(afterGuards.rows[0].c).toBe(beforeGuards.rows[0].c);
    expect(afterSites.rows[0].c).toBe(beforeSites.rows[0].c);
  });

  it('blocks supervisor from owner actions (403) and scopes GET /api/sites to assigned sites only', async () => {
    const { agent, csrfToken } = await signIn(app, supEmail, supPass);

    const sitesRes = await agent.get('/api/sites');
    expect(sitesRes.status).toBe(200);
    expect(sitesRes.body.sites).toHaveLength(1);
    expect(sitesRes.body.sites[0].id).toBe(ids.site1Id);

    const guardsGet = await agent.get('/api/guards');
    expect(guardsGet.status).toBe(403);

    const sitePost = await agent
      .post('/api/sites')
      .set('X-CSRF-Token', csrfToken)
      .send({ siteCode: 'SUP-TRY', name: 'Unauthorized' });
    expect(sitePost.status).toBe(403);

    const guardPost = await agent
      .post('/api/guards')
      .set('X-CSRF-Token', csrfToken)
      .send({ guardCode: 'G-SUP', name: 'No Perm', phone: '9876543210' });
    expect(guardPost.status).toBe(403);
  });

  it('prevents Agency A from reading or editing Agency B records by guessing an ID', async () => {
    const { agent, csrfToken } = await signIn(app, ownerEmail, ownerPass);

    // Agency A owner lists sites and guards — Agency B items absent
    const sitesRes = await agent.get('/api/sites?includeInactive=true');
    expect(sitesRes.body.sites.some((s) => s.id === ids.siteBId)).toBe(false);

    const guardsRes = await agent.get('/api/guards?includeInactive=true');
    expect(guardsRes.body.guards.some((g) => g.id === ids.guardBId)).toBe(
      false
    );

    // Guessing Agency B IDs for edits returns 404 and leaves Agency B untouched
    const editSiteB = await agent
      .patch(`/api/sites/${ids.siteBId}`)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Hacked Site' });
    expect(editSiteB.status).toBe(404);

    const editGuardB = await agent
      .patch(`/api/guards/${ids.guardBId}`)
      .set('X-CSRF-Token', csrfToken)
      .send({ name: 'Hacked Guard' });
    expect(editGuardB.status).toBe(404);

    const crossElig = await agent
      .put(`/api/guards/${ids.guardIds[0]}/eligibility/${ids.siteBId}`)
      .set('X-CSRF-Token', csrfToken)
      .send({ isEligible: true, isBanned: false });
    expect(crossElig.status).toBe(404);

    const { rows } = await pool.query('SELECT name FROM sites WHERE id = $1', [
      ids.siteBId,
    ]);
    expect(rows[0].name).toBe('BKC Tower Alpha');
  });
});
