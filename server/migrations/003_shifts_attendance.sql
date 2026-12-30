-- Phase 3: Shift Slots, Assignments, and Append-Only Attendance Audit Events

CREATE TABLE IF NOT EXISTS shift_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES agencies(id),
  site_id UUID NOT NULL REFERENCES sites(id),
  shift_date DATE NOT NULL,
  slot_label TEXT NOT NULL DEFAULT 'Post-1',
  shift_bucket TEXT NOT NULL CHECK (shift_bucket IN ('DAY', 'NIGHT')),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('OPEN', 'COVERED', 'AT_RISK', 'UNFILLED', 'CLOSED')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at > start_at),
  UNIQUE (agency_id, site_id, shift_date, start_at, slot_label)
);

CREATE INDEX IF NOT EXISTS idx_slots_supervisor_window
  ON shift_slots (agency_id, site_id, shift_date, status);

CREATE TABLE IF NOT EXISTS assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES agencies(id),
  shift_slot_id UUID NOT NULL REFERENCES shift_slots(id),
  guard_id UUID NOT NULL REFERENCES guards(id),
  status TEXT NOT NULL CHECK (
    status IN (
      'SCHEDULED',
      'PROMPTED',
      'CONFIRMED',
      'LEAVE_REPORTED',
      'NO_REPLY',
      'AT_RISK',
      'NO_SHOW',
      'ON_SHIFT',
      'CHECKED_OUT',
      'REPLACED',
      'CANCELLED'
    )
  ),
  verification TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (
    verification IN ('UNVERIFIED', 'VERIFIED', 'DISPUTED')
  ),
  is_active_for_slot BOOLEAN NOT NULL DEFAULT true,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_assignment_per_slot
  ON assignments (shift_slot_id)
  WHERE is_active_for_slot = true;

CREATE TABLE IF NOT EXISTS attendance_events (
  id BIGSERIAL PRIMARY KEY,
  agency_id UUID NOT NULL REFERENCES agencies(id),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  event_type TEXT NOT NULL,
  old_state TEXT NOT NULL,
  new_state TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id UUID REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  request_id TEXT,
  response_snapshot_json JSONB,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_events_request_id
  ON attendance_events (agency_id, request_id)
  WHERE request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_events_entity
  ON attendance_events (agency_id, entity_type, entity_id, occurred_at DESC);

-- Enforce immutability at the PostgreSQL database layer regardless of role.
CREATE OR REPLACE FUNCTION prevent_attendance_events_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'attendance_events is append-only: % is forbidden', TG_OP
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_attendance_events_no_update_delete ON attendance_events;

CREATE TRIGGER trg_attendance_events_no_update_delete
  BEFORE UPDATE OR DELETE ON attendance_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_attendance_events_mutation();
