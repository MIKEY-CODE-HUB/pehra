import bcrypt from 'bcryptjs';
import { getPool } from '../db/pool.js';
import { runMigrations } from '../db/migrate.js';
import { getConfig } from '../config/env.js';
import { todayInKolkata } from '../http/validate.js';

/**
 * Idempotently seed Agency A (with Owner + Supervisor + fake sites & guards)
 * and Agency B (for tenant-isolation verification in tests).
 * Uses credentials from environment variables for the primary agency.
 */
export async function seedPhase2Data(pool = getPool()) {
  const ownerEmail = process.env.SEED_OWNER_EMAIL || 'owner@pehra.local';
  const ownerPass = process.env.SEED_OWNER_PASSWORD || 'PehraOwner123!';
  const supEmail =
    process.env.SEED_SUPERVISOR_EMAIL || 'supervisor@pehra.local';
  const supPass = process.env.SEED_SUPERVISOR_PASSWORD || 'PehraSup123!';

  const ownerHash = await bcrypt.hash(ownerPass, 10);
  const supHash = await bcrypt.hash(supPass, 10);
  const otherHash = await bcrypt.hash('OtherAgencyPass123!', 10);

  // Agency A
  const { rows: agencyARows } = await pool.query(
    `INSERT INTO agencies (name)
     VALUES ('Apex Guarding Pvt Ltd')
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`
  );
  const agencyAId = agencyARows[0].id;

  const { rows: ownerRows } = await pool.query(
    `INSERT INTO users (agency_id, role, name, email, phone_e164, password_hash)
     VALUES ($1, 'OWNER', 'Rajesh Sharma', $2, '+919000000001', $3)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [agencyAId, ownerEmail, ownerHash]
  );

  const { rows: supRows } = await pool.query(
    `INSERT INTO users (agency_id, role, name, email, phone_e164, password_hash)
     VALUES ($1, 'SUPERVISOR', 'Vikram Verma', $2, '+919000000002', $3)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [agencyAId, supEmail, supHash]
  );
  const supervisorId = supRows[0].id;

  const { rows: site1Rows } = await pool.query(
    `INSERT INTO sites (agency_id, site_code, name, address, requires_armed_licence)
     VALUES ($1, 'SITE-01', 'North Gate Warehouse', 'Okhla Phase 2, New Delhi', false)
     ON CONFLICT (agency_id, site_code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [agencyAId]
  );
  const site1Id = site1Rows[0].id;

  const { rows: site2Rows } = await pool.query(
    `INSERT INTO sites (agency_id, site_code, name, address, requires_armed_licence)
     VALUES ($1, 'SITE-02', 'Metro Depot West', 'Kirti Nagar, New Delhi', true)
     ON CONFLICT (agency_id, site_code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [agencyAId]
  );
  const site2Id = site2Rows[0].id;

  // Assign supervisor ONLY to SITE-01 (SITE-02 remains unassigned to test scoping)
  await pool.query(
    `INSERT INTO supervisor_sites (agency_id, user_id, site_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, site_id) DO NOTHING`,
    [agencyAId, supervisorId, site1Id]
  );

  const guardsToSeed = [
    ['G-101', 'Ramesh Kumar', '+919000000101', 'Govindpuri', null, null],
    [
      'G-102',
      'Suresh Yadav',
      '+919000000102',
      'Kalkaji',
      'DL-ARM-102',
      '2028-06-30',
    ],
    ['G-103', 'Mahesh Singh', '+919000000102', 'Kalkaji', null, null],
  ];

  const guardIds = [];
  for (const g of guardsToSeed) {
    const { rows } = await pool.query(
      `INSERT INTO guards (agency_id, guard_code, name, phone_e164, locality, armed_licence_no, armed_licence_expiry)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (agency_id, guard_code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [agencyAId, ...g]
    );
    guardIds.push(rows[0].id);
  }

  for (const gid of guardIds) {
    await pool.query(
      `INSERT INTO guard_site_eligibility (agency_id, guard_id, site_id, is_eligible, is_banned)
       VALUES ($1, $2, $3, true, false)
       ON CONFLICT (guard_id, site_id) DO NOTHING`,
      [agencyAId, gid, site1Id]
    );
  }

  // Agency B (for isolation testing)
  const { rows: agencyBRows } = await pool.query(
    `INSERT INTO agencies (name)
     VALUES ('ShieldOps Security')
     ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`
  );
  const agencyBId = agencyBRows[0].id;

  const { rows: ownerBRows } = await pool.query(
    `INSERT INTO users (agency_id, role, name, email, phone_e164, password_hash)
     VALUES ($1, 'OWNER', 'Meera Nair', 'owner-b@pehra.local', '+919000000099', $2)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
     RETURNING id`,
    [agencyBId, otherHash]
  );

  const { rows: siteBRows } = await pool.query(
    `INSERT INTO sites (agency_id, site_code, name, address)
     VALUES ($1, 'B-SITE-01', 'BKC Tower Alpha', 'Mumbai')
     ON CONFLICT (agency_id, site_code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [agencyBId]
  );

  const { rows: guardBRows } = await pool.query(
    `INSERT INTO guards (agency_id, guard_code, name, phone_e164, locality)
     VALUES ($1, 'BG-201', 'Karan Patel', '+919000000201', 'Bandra')
     ON CONFLICT (agency_id, guard_code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [agencyBId]
  );

  return {
    agencyAId,
    ownerAId: ownerRows[0].id,
    supervisorAId: supervisorId,
    site1Id,
    site2Id,
    guardIds,
    agencyBId,
    ownerBId: ownerBRows[0].id,
    siteBId: siteBRows[0].id,
    guardBId: guardBRows[0].id,
  };
}

function addOneDay(ymd) {
  const dt = new Date(`${ymd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

async function ensureSlotWithAssignment(
  pool,
  {
    agencyId,
    siteId,
    shiftDate,
    slotLabel,
    shiftBucket,
    startAt,
    endAt,
    slotStatus,
    guardId,
    assignmentStatus,
  }
) {
  await pool.query(
    `INSERT INTO shift_slots (
       agency_id, site_id, shift_date, slot_label, shift_bucket,
       start_at, end_at, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (agency_id, site_id, shift_date, start_at, slot_label)
     DO UPDATE SET
       shift_bucket = EXCLUDED.shift_bucket,
       end_at = EXCLUDED.end_at,
       status = EXCLUDED.status`,
    [
      agencyId,
      siteId,
      shiftDate,
      slotLabel,
      shiftBucket,
      startAt,
      endAt,
      slotStatus,
    ]
  );

  const { rows: slotRows } = await pool.query(
    `SELECT id FROM shift_slots
     WHERE agency_id = $1 AND site_id = $2 AND shift_date = $3
       AND start_at = $4 AND slot_label = $5`,
    [agencyId, siteId, shiftDate, startAt, slotLabel]
  );
  const slotId = slotRows[0].id;

  const { rows: existingAssign } = await pool.query(
    `SELECT id FROM assignments
     WHERE shift_slot_id = $1 AND is_active_for_slot = true`,
    [slotId]
  );
  if (existingAssign.length > 0) {
    await pool.query(
      `UPDATE assignments
       SET guard_id = $2,
           status = $3,
           verification = 'UNVERIFIED',
           confirmed_at = NULL,
           updated_at = now()
       WHERE id = $1`,
      [existingAssign[0].id, guardId, assignmentStatus]
    );
    return { slotId, assignmentId: existingAssign[0].id };
  }

  const { rows: assignRows } = await pool.query(
    `INSERT INTO assignments (
       agency_id, shift_slot_id, guard_id, status, verification, is_active_for_slot
     )
     VALUES ($1, $2, $3, $4, 'UNVERIFIED', true)
     RETURNING id`,
    [agencyId, slotId, guardId, assignmentStatus]
  );

  return { slotId, assignmentId: assignRows[0].id };
}

/**
 * Seed today's shifts in Asia/Kolkata:
 * - SITE-01 Morning (AT_RISK)
 * - SITE-01 Afternoon (CONFIRMED)
 * - SITE-01 Night crossing midnight (SCHEDULED)
 * - SITE-02 Unassigned site slot (AT_RISK)
 * - Agency B slot (AT_RISK)
 */
export async function seedPhase3Data(pool = getPool(), phase2Ids) {
  const ids = phase2Ids || (await seedPhase2Data(pool));
  const today = todayInKolkata();
  const tomorrow = addOneDay(today);

  const atRiskShift = await ensureSlotWithAssignment(pool, {
    agencyId: ids.agencyAId,
    siteId: ids.site1Id,
    shiftDate: today,
    slotLabel: 'Morning-Gate',
    shiftBucket: 'DAY',
    startAt: `${today}T06:00:00+05:30`,
    endAt: `${today}T14:00:00+05:30`,
    slotStatus: 'AT_RISK',
    guardId: ids.guardIds[0],
    assignmentStatus: 'AT_RISK',
  });

  const confirmedShift = await ensureSlotWithAssignment(pool, {
    agencyId: ids.agencyAId,
    siteId: ids.site1Id,
    shiftDate: today,
    slotLabel: 'Afternoon-Gate',
    shiftBucket: 'DAY',
    startAt: `${today}T14:00:00+05:30`,
    endAt: `${today}T22:00:00+05:30`,
    slotStatus: 'OPEN',
    guardId: ids.guardIds[1],
    assignmentStatus: 'CONFIRMED',
  });

  const nightShift = await ensureSlotWithAssignment(pool, {
    agencyId: ids.agencyAId,
    siteId: ids.site1Id,
    shiftDate: today,
    slotLabel: 'Night-Gate',
    shiftBucket: 'NIGHT',
    startAt: `${today}T22:00:00+05:30`,
    endAt: `${tomorrow}T06:00:00+05:30`,
    slotStatus: 'OPEN',
    guardId: ids.guardIds[2],
    assignmentStatus: 'SCHEDULED',
  });

  const unassignedSiteShift = await ensureSlotWithAssignment(pool, {
    agencyId: ids.agencyAId,
    siteId: ids.site2Id,
    shiftDate: today,
    slotLabel: 'Depot-Morning',
    shiftBucket: 'DAY',
    startAt: `${today}T06:00:00+05:30`,
    endAt: `${today}T14:00:00+05:30`,
    slotStatus: 'AT_RISK',
    guardId: ids.guardIds[1],
    assignmentStatus: 'AT_RISK',
  });

  const agencyBShift = await ensureSlotWithAssignment(pool, {
    agencyId: ids.agencyBId,
    siteId: ids.siteBId,
    shiftDate: today,
    slotLabel: 'Tower-Morning',
    shiftBucket: 'DAY',
    startAt: `${today}T06:00:00+05:30`,
    endAt: `${today}T14:00:00+05:30`,
    slotStatus: 'AT_RISK',
    guardId: ids.guardBId,
    assignmentStatus: 'AT_RISK',
  });

  return {
    ...ids,
    today,
    atRiskShift,
    confirmedShift,
    nightShift,
    unassignedSiteShift,
    agencyBShift,
  };
}

// Allow running directly via `npm run seed`
import { fileURLToPath } from 'node:url';
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  getConfig();
  const pool = getPool();
  runMigrations(pool)
    .then(() => seedPhase3Data(pool))
    .then((ids) => {
      console.log('Seed complete:', {
        agencyAId: ids.agencyAId,
        today: ids.today,
        sitesSeeded: 2,
        guardsSeeded: ids.guardIds.length,
        shiftsSeeded: 4,
      });
      return pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
