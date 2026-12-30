import { Router } from 'express';
import { z } from 'zod';
import { parseBody, uuidSchema } from '../validate.js';
import {
  httpError,
  requireAuth,
  requireCsrf,
  requireRole,
} from '../middleware.js';
import { withTransaction } from '../../db/pool.js';
import { insertAuditEvent } from '../../db/audit.js';

const createSiteSchema = z.object({
  siteCode: z.string().trim().min(1, 'Site code is required').max(40),
  name: z.string().trim().min(1, 'Site name is required').max(120),
  address: z.string().trim().max(250).optional().default(''),
  requiresArmedLicence: z.boolean().optional().default(false),
});

const updateSiteSchema = z
  .object({
    siteCode: z.string().trim().min(1).max(40).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    address: z.string().trim().max(250).optional(),
    requiresArmedLicence: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

function mapSiteRow(row) {
  return {
    id: row.id,
    agencyId: row.agency_id,
    siteCode: row.site_code,
    name: row.name,
    address: row.address,
    requiresArmedLicence: row.requires_armed_licence,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createSitesRouter({ pool }) {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req, res, next) => {
    try {
      const includeInactive =
        req.user.role === 'OWNER' && req.query.includeInactive === 'true';

      if (req.user.role === 'SUPERVISOR') {
        const { rows } = await pool.query(
          `SELECT s.*
           FROM sites s
           INNER JOIN supervisor_sites ss
             ON ss.site_id = s.id AND ss.agency_id = s.agency_id
           WHERE s.agency_id = $1
             AND ss.user_id = $2
             AND s.is_active = true
           ORDER BY s.site_code ASC`,
          [req.user.agencyId, req.user.id]
        );
        return res.status(200).json({ sites: rows.map(mapSiteRow) });
      }

      const { rows } = await pool.query(
        `SELECT *
         FROM sites
         WHERE agency_id = $1
           AND ($2::boolean = true OR is_active = true)
         ORDER BY is_active DESC, site_code ASC`,
        [req.user.agencyId, includeInactive]
      );
      return res.status(200).json({ sites: rows.map(mapSiteRow) });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/',
    requireRole('OWNER'),
    requireCsrf,
    async (req, res, next) => {
      try {
        const input = parseBody(createSiteSchema, req.body);
        const site = await withTransaction(async (client) => {
          const { rows } = await client.query(
            `INSERT INTO sites (agency_id, site_code, name, address, requires_armed_licence)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING *`,
            [
              req.user.agencyId,
              input.siteCode,
              input.name,
              input.address,
              input.requiresArmedLicence,
            ]
          );
          const created = mapSiteRow(rows[0]);
          await insertAuditEvent(client, {
            agencyId: req.user.agencyId,
            entityType: 'SITE',
            entityId: created.id,
            eventType: 'SITE_CREATED',
            oldState: 'NONE',
            newState: 'ACTIVE',
            actorType: req.user.role,
            actorId: req.user.id,
            reason: `Site ${created.siteCode} created`,
            metadata: {
              siteCode: created.siteCode,
              name: created.name,
              requiresArmedLicence: created.requiresArmedLicence,
            },
          });
          return created;
        }, pool);

        return res.status(201).json({ site });
      } catch (err) {
        if (err.code === '23505') {
          return next(
            httpError(
              409,
              'DUPLICATE_SITE_CODE',
              'A site with this site code already exists'
            )
          );
        }
        return next(err);
      }
    }
  );

  router.patch(
    '/:id',
    requireRole('OWNER'),
    requireCsrf,
    async (req, res, next) => {
      try {
        const siteId = parseBody(uuidSchema, req.params.id);
        const input = parseBody(updateSiteSchema, req.body);

        const site = await withTransaction(async (client) => {
          const { rows: existingRows } = await client.query(
            `SELECT * FROM sites WHERE id = $1 AND agency_id = $2 FOR UPDATE`,
            [siteId, req.user.agencyId]
          );
          if (existingRows.length === 0) {
            throw httpError(404, 'SITE_NOT_FOUND', 'Site not found');
          }
          const current = existingRows[0];

          const { rows } = await client.query(
            `UPDATE sites
             SET site_code = $3,
                 name = $4,
                 address = $5,
                 requires_armed_licence = $6,
                 updated_at = now()
             WHERE id = $1 AND agency_id = $2
             RETURNING *`,
            [
              siteId,
              req.user.agencyId,
              input.siteCode ?? current.site_code,
              input.name ?? current.name,
              input.address ?? current.address,
              input.requiresArmedLicence ?? current.requires_armed_licence,
            ]
          );
          const updated = mapSiteRow(rows[0]);

          await insertAuditEvent(client, {
            agencyId: req.user.agencyId,
            entityType: 'SITE',
            entityId: updated.id,
            eventType: 'SITE_UPDATED',
            oldState: current.is_active ? 'ACTIVE' : 'INACTIVE',
            newState: updated.isActive ? 'ACTIVE' : 'INACTIVE',
            actorType: req.user.role,
            actorId: req.user.id,
            reason: `Site ${updated.siteCode} updated`,
            metadata: {
              before: {
                siteCode: current.site_code,
                name: current.name,
                address: current.address,
                requiresArmedLicence: current.requires_armed_licence,
              },
              after: {
                siteCode: updated.siteCode,
                name: updated.name,
                address: updated.address,
                requiresArmedLicence: updated.requiresArmedLicence,
              },
            },
          });

          return updated;
        }, pool);

        return res.status(200).json({ site });
      } catch (err) {
        if (err.code === '23505') {
          return next(
            httpError(
              409,
              'DUPLICATE_SITE_CODE',
              'A site with this site code already exists'
            )
          );
        }
        return next(err);
      }
    }
  );

  router.post(
    '/:id/deactivate',
    requireRole('OWNER'),
    requireCsrf,
    async (req, res, next) => {
      try {
        const siteId = parseBody(uuidSchema, req.params.id);

        const site = await withTransaction(async (client) => {
          const { rows: existingRows } = await client.query(
            `SELECT * FROM sites WHERE id = $1 AND agency_id = $2 FOR UPDATE`,
            [siteId, req.user.agencyId]
          );
          if (existingRows.length === 0) {
            throw httpError(404, 'SITE_NOT_FOUND', 'Site not found');
          }
          const current = existingRows[0];

          const { rows } = await client.query(
            `UPDATE sites
             SET is_active = false, updated_at = now()
             WHERE id = $1 AND agency_id = $2
             RETURNING *`,
            [siteId, req.user.agencyId]
          );
          const deactivated = mapSiteRow(rows[0]);

          await insertAuditEvent(client, {
            agencyId: req.user.agencyId,
            entityType: 'SITE',
            entityId: deactivated.id,
            eventType: 'SITE_DEACTIVATED',
            oldState: current.is_active ? 'ACTIVE' : 'INACTIVE',
            newState: 'INACTIVE',
            actorType: req.user.role,
            actorId: req.user.id,
            reason: `Site ${deactivated.siteCode} deactivated`,
          });

          return deactivated;
        }, pool);

        return res.status(200).json({ site });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
