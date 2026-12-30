/**
 * Pure domain state machine for Pehra shift slots and assignments.
 * Any transition not explicitly listed here is rejected with 409.
 */

export const ASSIGNMENT_TRANSITIONS = Object.freeze({
  SCHEDULED: {
    SUPERVISOR_MARK_PRESENT: 'ON_SHIFT',
    SUPERVISOR_MARK_NO_SHOW: 'NO_SHOW',
  },
  PROMPTED: {
    SUPERVISOR_MARK_PRESENT: 'ON_SHIFT',
    SUPERVISOR_MARK_NO_SHOW: 'NO_SHOW',
  },
  CONFIRMED: {
    SUPERVISOR_MARK_PRESENT: 'ON_SHIFT',
    SUPERVISOR_MARK_NO_SHOW: 'NO_SHOW',
  },
  NO_REPLY: {
    SUPERVISOR_MARK_PRESENT: 'ON_SHIFT',
    SUPERVISOR_MARK_NO_SHOW: 'NO_SHOW',
  },
  AT_RISK: {
    SUPERVISOR_MARK_PRESENT: 'ON_SHIFT',
    SUPERVISOR_MARK_NO_SHOW: 'NO_SHOW',
  },
});

export const SLOT_TRANSITIONS = Object.freeze({
  OPEN: {
    SUPERVISOR_MARK_PRESENT: 'COVERED',
    SUPERVISOR_MARK_NO_SHOW: 'AT_RISK',
  },
  AT_RISK: {
    SUPERVISOR_MARK_PRESENT: 'COVERED',
    SUPERVISOR_MARK_NO_SHOW: 'AT_RISK',
  },
  COVERED: {
    SUPERVISOR_MARK_NO_SHOW: 'AT_RISK',
  },
});

export function transitionAssignment(currentStatus, event) {
  const allowed = ASSIGNMENT_TRANSITIONS[currentStatus];
  if (!allowed || !allowed[event]) {
    const err = new Error(
      `Invalid transition: assignment cannot move from ${currentStatus} via ${event}`
    );
    err.status = 409;
    err.code = 'STATE_TRANSITION_REJECTED';
    throw err;
  }
  return allowed[event];
}

export function transitionSlot(currentStatus, event) {
  const allowed = SLOT_TRANSITIONS[currentStatus];
  if (!allowed || !allowed[event]) {
    const err = new Error(
      `Invalid transition: slot cannot move from ${currentStatus} via ${event}`
    );
    err.status = 409;
    err.code = 'STATE_TRANSITION_REJECTED';
    throw err;
  }
  return allowed[event];
}
