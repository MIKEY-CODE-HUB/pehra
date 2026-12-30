import { withTransaction } from '../db/pool.js';
import {
  transitionAssignment,
  transitionSlot,
} from '../domain/state-machine.js';
import { httpError } from '../http/middleware.js';

const DEFAULT_PRESENT_REASON = 'Supervisor confirmed presence at site';

/**
 * Mark an assignment ON_SHIFT (VERIFIED) and its slot COVERED inside one
 * PostgreSQL transaction together with an append-only audit row.
 *
 * - Same requestId replays the original committed response idempotently.
 * - Concurrent requests with different requestIds lock the assignment row:
 *   first succeeds (200), second hits ON_SHIFT -> rejected with 409.
 * - Any failure (including audit insert) rolls back the entire transaction.
 */
export async function markAssignmentPresent(
  pool,
  { assignmentId, user, requestId, reason, beforeAuditInsert }
) {
  return withTransaction(async (client) => {
    if (requestId) {
      const { rows: existingAudit } = await client.query(
        `SELECT response_snapshot_json
         FROM attendance_events
         WHERE agency_id = $1 AND request_id = $2`,
        [user.agencyId, requestId]
      );
      if (existingAudit.length > 0 && existingAudit[0].response_snapshot_json) {
        return {
          replayed: true,
          payload: existingAudit[0].response_snapshot_json,
        };
      }
    }

    const { rows: lockedRows } = await client.query(
      `SELECT
         a.id AS assignment_id,
         a.agency_id,
         a.shift_slot_id,
         a.guard_id,
         a.status AS assignment_status,
         a.verification,
         a.is_active_for_slot,
         s.site_id,
         s.status AS slot_status
       FROM assignments a
       INNER JOIN shift_slots s
         ON s.id = a.shift_slot_id AND s.agency_id = a.agency_id
       WHERE a.id = $1 AND a.agency_id = $2
       FOR UPDATE OF a, s`,
      [assignmentId, user.agencyId]
    );

    if (lockedRows.length === 0) {
      throw httpError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found');
    }

    const current = lockedRows[0];

    if (user.role === 'SUPERVISOR') {
      const { rows: supAccess } = await client.query(
        `SELECT 1
         FROM supervisor_sites
         WHERE agency_id = $1 AND user_id = $2 AND site_id = $3`,
        [user.agencyId, user.id, current.site_id]
      );
      if (supAccess.length === 0) {
        throw httpError(403, 'FORBIDDEN', 'You are not assigned to this site');
      }
    }

    if (!current.is_active_for_slot) {
      throw httpError(
        409,
        'STATE_TRANSITION_REJECTED',
        'Assignment is no longer active for this slot'
      );
    }

    const nextAssignmentStatus = transitionAssignment(
      current.assignment_status,
      'SUPERVISOR_MARK_PRESENT'
    );
    const nextSlotStatus = transitionSlot(
      current.slot_status,
      'SUPERVISOR_MARK_PRESENT'
    );

    const { rows: updatedAssignments } = await client.query(
      `UPDATE assignments
       SET status = $3,
           verification = 'VERIFIED',
           confirmed_at = now(),
           updated_at = now()
       WHERE id = $1 AND agency_id = $2
       RETURNING id, shift_slot_id, guard_id, status, verification, confirmed_at`,
      [assignmentId, user.agencyId, nextAssignmentStatus]
    );

    const { rows: updatedSlots } = await client.query(
      `UPDATE shift_slots
       SET status = $3
       WHERE id = $1 AND agency_id = $2
       RETURNING id, site_id, shift_date, status`,
      [current.shift_slot_id, user.agencyId, nextSlotStatus]
    );

    const auditReason =
      reason && reason.trim() ? reason.trim() : DEFAULT_PRESENT_REASON;

    if (typeof beforeAuditInsert === 'function') {
      await beforeAuditInsert(client);
    }

    const snapshot = {
      assignment: {
        id: updatedAssignments[0].id,
        shiftSlotId: updatedAssignments[0].shift_slot_id,
        guardId: updatedAssignments[0].guard_id,
        status: updatedAssignments[0].status,
        verification: updatedAssignments[0].verification,
        confirmedAt: updatedAssignments[0].confirmed_at,
      },
      slot: {
        id: updatedSlots[0].id,
        siteId: updatedSlots[0].site_id,
        shiftDate: updatedSlots[0].shift_date,
        status: updatedSlots[0].status,
      },
    };

    const { rows: auditRows } = await client.query(
      `INSERT INTO attendance_events (
         agency_id, entity_type, entity_id, event_type,
         old_state, new_state, actor_type, actor_id,
         reason, request_id, response_snapshot_json
       )
       VALUES ($1, 'ASSIGNMENT', $2, 'SUPERVISOR_MARK_PRESENT', $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, event_type, old_state, new_state, actor_type, actor_id, reason, occurred_at`,
      [
        user.agencyId,
        assignmentId,
        current.assignment_status,
        nextAssignmentStatus,
        user.role,
        user.id,
        auditReason,
        requestId || null,
        JSON.stringify(snapshot),
      ]
    );

    return {
      replayed: false,
      payload: {
        ...snapshot,
        auditEvent: {
          id: auditRows[0].id,
          eventType: auditRows[0].event_type,
          oldState: auditRows[0].old_state,
          newState: auditRows[0].new_state,
          actorType: auditRows[0].actor_type,
          actorId: auditRows[0].actor_id,
          reason: auditRows[0].reason,
          occurredAt: auditRows[0].occurred_at,
        },
      },
    };
  }, pool);
}
