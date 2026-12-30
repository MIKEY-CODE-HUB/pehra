import { Router } from 'express';
import { z } from 'zod';
import {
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
import { markAssignmentPresent } from '../../services/attendance.js';

const confirmSchema = z.object({
  action: z.literal('PRESENT'),
  reason: z.string().trim().max(250).optional().default(''),
});

function formatTimeIst(isoOrDate) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(isoOrDate));
}

function dateInKolkata(isoOrDate) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(isoOrDate));
}

function classifyBucket(assignmentStatus) {
  if (assignmentStatus === 'ON_SHIFT' || assignmentStatus === 'CHECKED_OUT') {
    return 'present';
  }
  if (assignmentStatus === 'CONFIRMED') {
    return 'confirmed';
  }
  if (
    assignmentStatus === 'AT_RISK' ||
    assignmentStatus === 'LEAVE_REPORTED' ||
    assignmentStatus === 'NO_SHOW'
  ) {
    return 'atRisk';
  }
  return 'pending';
}

const BUCKET_PRIORITY = {
  atRisk: 0,
  pending: 1,
  confirmed: 2,
  present: 3,
};

export function createSupervisorRouter({ pool, testHooks = {} }) {
  const router = Router();
  router.use(requireAuth, requireRole('SUPERVISOR', 'OWNER'));

  router.get('/supervisor/today', async (req, res, next) => {
    try {
      const targetDate = req.query.date
        ? String(req.query.date)
        : todayInKolkata();
      if (!isValidCalendarDate(targetDate)) {
        throw httpError(
          422,
          'VALIDATION_ERROR',
          'date must be a valid YYYY-MM-DD date'
        );
      }

      let filterSiteId = null;
      if (req.query.siteId) {
        filterSiteId = parseBody(uuidSchema, String(req.query.siteId));
        const { rows: siteExists } = await pool.query(
          `SELECT id FROM sites WHERE id = $1 AND agency_id = $2`,
          [filterSiteId, req.user.agencyId]
        );
        if (siteExists.length === 0) {
          throw httpError(404, 'SITE_NOT_FOUND', 'Site not found');
        }

        if (req.user.role === 'SUPERVISOR') {
          const { rows: assigned } = await pool.query(
            `SELECT 1 FROM supervisor_sites
             WHERE agency_id = $1 AND user_id = $2 AND site_id = $3`,
            [req.user.agencyId, req.user.id, filterSiteId]
          );
          if (assigned.length === 0) {
            throw httpError(
              403,
              'FORBIDDEN',
              'You are not assigned to this site'
            );
          }
        }
      }

      const isToday = targetDate === todayInKolkata();
      const params = [req.user.agencyId, targetDate, isToday];
      let scopeClause = '';
      if (req.user.role === 'SUPERVISOR') {
        params.push(req.user.id);
        scopeClause += ` AND EXISTS (
          SELECT 1 FROM supervisor_sites ss
          WHERE ss.agency_id = s.agency_id
            AND ss.user_id = $${params.length}
            AND ss.site_id = s.site_id
        )`;
      }
      if (filterSiteId) {
        params.push(filterSiteId);
        scopeClause += ` AND s.site_id = $${params.length}`;
      }

      const { rows } = await pool.query(
        `SELECT
           s.id AS slot_id,
           s.site_id,
           s.shift_date,
           s.slot_label,
           s.shift_bucket,
           s.start_at,
           s.end_at,
           s.status AS slot_status,
           st.site_code,
           st.name AS site_name,
           a.id AS assignment_id,
           a.status AS assignment_status,
           a.verification,
           a.confirmed_at,
           g.id AS guard_id,
           g.guard_code,
           g.name AS guard_name,
           g.phone_e164 AS guard_phone
         FROM shift_slots s
         INNER JOIN sites st
           ON st.id = s.site_id AND st.agency_id = s.agency_id
         INNER JOIN assignments a
           ON a.shift_slot_id = s.id
          AND a.agency_id = s.agency_id
          AND a.is_active_for_slot = true
         INNER JOIN guards g
           ON g.id = a.guard_id AND g.agency_id = a.agency_id
         WHERE s.agency_id = $1
           AND (
             s.shift_date = $2::date
             OR ($3::boolean = true AND s.start_at <= now() AND s.end_at >= now())
           )
           ${scopeClause}`,
        params
      );

      const counts = { present: 0, confirmed: 0, pending: 0, atRisk: 0 };
      const slots = rows
        .map((r) => {
          const bucket = classifyBucket(r.assignment_status);
          counts[bucket] += 1;
          const startDateIst = dateInKolkata(r.start_at);
          const endDateIst = dateInKolkata(r.end_at);
          return {
            slotId: r.slot_id,
            siteId: r.site_id,
            siteCode: r.site_code,
            siteName: r.site_name,
            shiftDate:
              r.shift_date instanceof Date
                ? r.shift_date.toISOString().slice(0, 10)
                : String(r.shift_date).slice(0, 10),
            slotLabel: r.slot_label,
            shiftBucket: r.shift_bucket,
            startAt: r.start_at,
            endAt: r.end_at,
            startTimeIst: formatTimeIst(r.start_at),
            endTimeIst: formatTimeIst(r.end_at),
            crossesMidnight: endDateIst > startDateIst,
            slotStatus: r.slot_status,
            assignmentId: r.assignment_id,
            assignmentStatus: r.assignment_status,
            verification: r.verification,
            confirmedAt: r.confirmed_at,
            category: bucket,
            guard: {
              id: r.guard_id,
              guardCode: r.guard_code,
              name: r.guard_name,
              phone: r.guard_phone,
            },
          };
        })
        .sort((a, b) => {
          const diff =
            BUCKET_PRIORITY[a.category] - BUCKET_PRIORITY[b.category];
          if (diff !== 0) return diff;
          return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
        });

      return res.status(200).json({
        date: targetDate,
        counts,
        slots,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/assignments/:id/confirm',
    requireCsrf,
    async (req, res, next) => {
      try {
        const assignmentId = parseBody(uuidSchema, req.params.id);
        const input = parseBody(confirmSchema, req.body);
        const requestId = req.get('x-request-id')?.trim();

        if (!requestId) {
          throw httpError(
            422,
            'VALIDATION_ERROR',
            'X-Request-Id header is required for attendance confirmation'
          );
        }

        const result = await markAssignmentPresent(pool, {
          assignmentId,
          user: req.user,
          requestId,
          reason: input.reason,
          beforeAuditInsert: testHooks.beforeAuditInsert,
        });

        return res.status(200).json(result.payload);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/assignments/:id/audit', async (req, res, next) => {
    try {
      const assignmentId = parseBody(uuidSchema, req.params.id);

      const { rows: assignRows } = await pool.query(
        `SELECT a.id, s.site_id
         FROM assignments a
         INNER JOIN shift_slots s
           ON s.id = a.shift_slot_id AND s.agency_id = a.agency_id
         WHERE a.id = $1 AND a.agency_id = $2`,
        [assignmentId, req.user.agencyId]
      );
      if (assignRows.length === 0) {
        throw httpError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found');
      }

      if (req.user.role === 'SUPERVISOR') {
        const { rows: supAccess } = await pool.query(
          `SELECT 1 FROM supervisor_sites
           WHERE agency_id = $1 AND user_id = $2 AND site_id = $3`,
          [req.user.agencyId, req.user.id, assignRows[0].site_id]
        );
        if (supAccess.length === 0) {
          throw httpError(
            403,
            'FORBIDDEN',
            'You are not assigned to this site'
          );
        }
      }

      const { rows } = await pool.query(
        `SELECT id, entity_type, entity_id, event_type, old_state, new_state,
                actor_type, actor_id, reason, request_id, occurred_at
         FROM attendance_events
         WHERE agency_id = $1 AND entity_type = 'ASSIGNMENT' AND entity_id = $2
         ORDER BY occurred_at DESC, id DESC`,
        [req.user.agencyId, assignmentId]
      );

      return res.status(200).json({ events: rows });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
