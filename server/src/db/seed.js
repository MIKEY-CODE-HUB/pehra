import bcrypt from 'bcryptjs';
import { getPool } from '../db/pool.js';
import { runMigrations } from '../db/migrate.js';
import { getConfig } from '../config/env.js';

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

// Allow running directly via `npm run seed`
import { fileURLToPath } from 'node:url';
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  getConfig();
  const pool = getPool();
  runMigrations(pool)
    .then(() => seedPhase2Data(pool))
    .then((ids) => {
      console.log('Seed complete:', {
        agencyAId: ids.agencyAId,
        sitesSeeded: 2,
        guardsSeeded: ids.guardIds.length,
      });
      return pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
