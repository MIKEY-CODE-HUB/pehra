-- Phase 4 Demo-Readiness: add optional metadata_json to attendance_events
-- so site, guard, and eligibility audit rows can store structured context.

ALTER TABLE attendance_events
  ADD COLUMN IF NOT EXISTS metadata_json JSONB;
