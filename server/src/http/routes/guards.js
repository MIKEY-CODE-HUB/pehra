import { Router } from 'express';
import { z } from 'zod';
import {
  indianPhoneSchema,
  isValidCalendarDate,
  parseBody,
  todayInKolkata,
  uuidSchema,
} from '../validate.js';
import {
  httpError,
  requireAuth,
  requireCsrf,
  requireRole,
} from '../middleware.js';

const optionalExpirySchema = z
  .union([z.string().trim(), z.null(), z.undefined()])
  .transform((val, ctx) => {
    if (!val) return null;
    if (!isValidCalendarDate(val)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Licence expiry must be a valid YYYY-MM-DD date',
      });
      return z.NEVER;
    }
    if (val < todayInKolkata()) {
      ctx.addIssue({
        code: 'custom',
        message: 'Licence expiry date cannot be in the past',
      });
      return z.NEVER;
    }
    return val;
  });

const createGuardSchema = z.object({
  guardCode: z.string().trim().min(1, 'Guard code is required').max(40),
  name: z.string().trim().min(1, 'Guard name is required').max(120),
  phone: indianPhoneSchema,
  locality: z.string().trim().max(120).optional().default(''),
  armedLicenceNo: z
    .string()
    .trim()
    .max(60)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  armedLicenceExpiry: optionalExpirySchema,
});

const updateGuardSchema = z
  .object({
    guardCode: z.string().trim().min(1).max(40).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    phone: indianPhoneSchema.optional(),
    locality: z.string().trim().max(120).optional(),
    armedLicenceNo: z
      .string()
      .trim()
      .max(60)
      .optional()
      .nullable()
      .transform((v) => (v === undefined ? undefined : v ? v : null)),
    armedLicenceExpiry: z
      .union([z.string().trim(), z.null()])
      .optional()
      .transform((val, ctx) => {
        if (val === undefined) return undefined;
        if (!val) return null;
        if (!isValidCalendarDate(val)) {
          ctx.addIssue({
            code: 'custom',
            message: 'Licence expiry must be a valid YYYY-MM-DD date',
          });
          return z.NEVER;
        }
        if (val < todayInKolkata()) {
          ctx.addIssue({
            code: 'custom',
            message: 'Licence expiry date cannot be in the past',
          });
          return z.NEVER;
        }
        return val;
      }),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

const eligibilitySchema = z.object({
  isEligible: z.boolean(),
  isBanned: z.boolean().default(false),
  banReason: z.string().trim().max(250).optional().default(''),
});

function formatDateOnly(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).slice(0, 10);
}

function mapGuardRow(row, eligibility = []) {
  return {
    id: row.id,
    agencyId: row.agency_id,
    guardCode: row.guard_code,
    name: row.name,
    phone: row.phone_e164,
    locality: row.locality,
    armedLicenceNo: row.armed_licence_no,
    armedLicenceExpiry: formatDateOnly(row.armed_licence_expiry),
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    eligibility,
  };
}

async function getSharedPhoneWarnings(
  pool,
  agencyId,
  phoneE164,
  excludeGuardId
) {
  const { rows } = await pool.query(
    `SELECT guard_code, name
     FROM guards
     WHERE agency_id = $1
       AND phone_e164 = $2
       AND is_active = true
       AND ($3::uuid IS NULL OR id <> $3)`,
    [agencyId, phoneE164, excludeGuardId || null]
  );
  if (rows.length === 0) return [];
  const names = rows.map((r) => `${r.guard_code} (${r.name})`).join(', ');
  return [`Shared phone number: also used by active guard(s) ${names}`];
}

export function createGuardsRouter({ pool }) {
  const router = Router();
  router.use(requireAuth, requireRole('OWNER'));

  router.get('/', async (req, res, next) => {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const { rows: guardRows } = await pool.query(
        `SELECT *
         FROM guards
         WHERE agency_id = $1
           AND ($2::boolean = true OR is_active = true)
         ORDER BY is_active DESC, guard_code ASC`,
        [req.user.agencyId, includeInactive]
      );

      const { rows: eligRows } = await pool.query(
        `SELECT e.guard_id, e.site_id, e.is_eligible, e.is_banned, e.ban_reason,
                s.site_code, s.name AS site_name
         FROM guard_site_eligibility e
         INNER JOIN sites s
           ON s.id = e.site_id AND s.agency_id = e.agency_id
         WHERE e.agency_id = $1
         ORDER BY s.site_code ASC`,
        [req.user.agencyId]
      );

      const eligByGuard = new Map();
      for (const e of eligRows) {
        const list = eligByGuard.get(e.guard_id) || [];
        list.push({
          siteId: e.site_id,
          siteCode: e.site_code,
          siteName: e.site_name,
          isEligible: e.is_eligible,
          isBanned: e.is_banned,
          banReason: e.ban_reason,
        });
        eligByGuard.set(e.guard_id, list);
      }

      const guards = guardRows.map((g) =>
        mapGuardRow(g, eligByGuard.get(g.id) || [])
      );
      return res.status(200).json({ guards });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', requireCsrf, async (req, res, next) => {
    try {
      const input = parseBody(createGuardSchema, req.body);
      const { rows } = await pool.query(
        `INSERT INTO guards (
           agency_id, guard_code, name, phone_e164, locality,
           armed_licence_no, armed_licence_expiry
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          req.user.agencyId,
          input.guardCode,
          input.name,
          input.phone,
          input.locality,
          input.armedLicenceNo,
          input.armedLicenceExpiry,
        ]
      );
      const guardRow = rows[0];
      const warnings = await getSharedPhoneWarnings(
        pool,
        req.user.agencyId,
        guardRow.phone_e164,
        guardRow.id
      );
      return res
        .status(201)
        .json({ guard: mapGuardRow(guardRow, []), warnings });
    } catch (err) {
      if (err.code === '23505') {
        return next(
          httpError(
            409,
            'DUPLICATE_GUARD_CODE',
            'A guard with this guard code already exists'
          )
        );
      }
      return next(err);
    }
  });

  router.patch('/:id', requireCsrf, async (req, res, next) => {
    try {
      const guardId = parseBody(uuidSchema, req.params.id);
      const input = parseBody(updateGuardSchema, req.body);

      const { rows: existingRows } = await pool.query(
        `SELECT * FROM guards WHERE id = $1 AND agency_id = $2`,
        [guardId, req.user.agencyId]
      );
      if (existingRows.length === 0) {
        throw httpError(404, 'GUARD_NOT_FOUND', 'Guard not found');
      }
      const current = existingRows[0];

      const nextPhone = input.phone ?? current.phone_e164;
      const nextExpiry =
        input.armedLicenceExpiry !== undefined
          ? input.armedLicenceExpiry
          : formatDateOnly(current.armed_licence_expiry);
      const nextLicenceNo =
        input.armedLicenceNo !== undefined
          ? input.armedLicenceNo
          : current.armed_licence_no;

      const { rows } = await pool.query(
        `UPDATE guards
         SET guard_code = $3,
             name = $4,
             phone_e164 = $5,
             locality = $6,
             armed_licence_no = $7,
             armed_licence_expiry = $8,
             updated_at = now()
         WHERE id = $1 AND agency_id = $2
         RETURNING *`,
        [
          guardId,
          req.user.agencyId,
          input.guardCode ?? current.guard_code,
          input.name ?? current.name,
          nextPhone,
          input.locality ?? current.locality,
          nextLicenceNo,
          nextExpiry,
        ]
      );

      const warnings = await getSharedPhoneWarnings(
        pool,
        req.user.agencyId,
        rows[0].phone_e164,
        guardId
      );
      return res.status(200).json({ guard: mapGuardRow(rows[0]), warnings });
    } catch (err) {
      if (err.code === '23505') {
        return next(
          httpError(
            409,
            'DUPLICATE_GUARD_CODE',
            'A guard with this guard code already exists'
          )
        );
      }
      return next(err);
    }
  });

  router.post('/:id/deactivate', requireCsrf, async (req, res, next) => {
    try {
      const guardId = parseBody(uuidSchema, req.params.id);
      const { rows } = await pool.query(
        `UPDATE guards
         SET is_active = false, updated_at = now()
         WHERE id = $1 AND agency_id = $2
         RETURNING *`,
        [guardId, req.user.agencyId]
      );
      if (rows.length === 0) {
        throw httpError(404, 'GUARD_NOT_FOUND', 'Guard not found');
      }
      return res.status(200).json({ guard: mapGuardRow(rows[0]) });
    } catch (err) {
      return next(err);
    }
  });

  router.put(
    '/:guardId/eligibility/:siteId',
    requireCsrf,
    async (req, res, next) => {
      try {
        const guardId = parseBody(uuidSchema, req.params.guardId);
        const siteId = parseBody(uuidSchema, req.params.siteId);
        const input = parseBody(eligibilitySchema, req.body);

        const { rows: guardCheck } = await pool.query(
          `SELECT id FROM guards WHERE id = $1 AND agency_id = $2`,
          [guardId, req.user.agencyId]
        );
        if (guardCheck.length === 0) {
          throw httpError(404, 'GUARD_NOT_FOUND', 'Guard not found');
        }

        const { rows: siteCheck } = await pool.query(
          `SELECT id FROM sites WHERE id = $1 AND agency_id = $2`,
          [siteId, req.user.agencyId]
        );
        if (siteCheck.length === 0) {
          throw httpError(404, 'SITE_NOT_FOUND', 'Site not found');
        }

        const effectiveEligible = input.isBanned ? false : input.isEligible;
        const { rows } = await pool.query(
          `INSERT INTO guard_site_eligibility (
             agency_id, guard_id, site_id, is_eligible, is_banned, ban_reason, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, now())
           ON CONFLICT (guard_id, site_id) DO UPDATE
             SET is_eligible = EXCLUDED.is_eligible,
                 is_banned = EXCLUDED.is_banned,
                 ban_reason = EXCLUDED.ban_reason,
                 updated_at = now()
           RETURNING *`,
          [
            req.user.agencyId,
            guardId,
            siteId,
            effectiveEligible,
            input.isBanned,
            input.isBanned ? input.banReason : '',
          ]
        );

        return res.status(200).json({
          eligibility: {
            guardId: rows[0].guard_id,
            siteId: rows[0].site_id,
            isEligible: rows[0].is_eligible,
            isBanned: rows[0].is_banned,
            banReason: rows[0].ban_reason,
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
