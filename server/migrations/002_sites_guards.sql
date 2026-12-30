-- Phase 2: Agencies, Users, Supervisor-Site mappings, Sites, Guards, and Site Eligibility
-- Every tenant-scoped row carries agency_id.

CREATE TABLE IF NOT EXISTS agencies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES agencies(id),
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'SUPERVISOR')),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone_e164 TEXT,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (agency_id, phone_e164)
);

CREATE TABLE IF NOT EXISTS sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES agencies(id),
  site_code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  requires_armed_licence BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (agency_id, site_code)
);

CREATE TABLE IF NOT EXISTS supervisor_sites (
  agency_id UUID NOT NULL REFERENCES agencies(id),
  user_id UUID NOT NULL REFERENCES users(id),
  site_id UUID NOT NULL REFERENCES sites(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, site_id)
);

CREATE TABLE IF NOT EXISTS guards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL REFERENCES agencies(id),
  guard_code TEXT NOT NULL,
  name TEXT NOT NULL,
  -- Phone is intentionally NOT unique: guards may share household/family phones.
  phone_e164 TEXT NOT NULL,
  locality TEXT NOT NULL DEFAULT '',
  armed_licence_no TEXT,
  armed_licence_expiry DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (agency_id, guard_code)
);

CREATE INDEX IF NOT EXISTS idx_guards_agency_phone
  ON guards (agency_id, phone_e164);

CREATE TABLE IF NOT EXISTS guard_site_eligibility (
  agency_id UUID NOT NULL REFERENCES agencies(id),
  guard_id UUID NOT NULL REFERENCES guards(id),
  site_id UUID NOT NULL REFERENCES sites(id),
  is_eligible BOOLEAN NOT NULL DEFAULT true,
  is_banned BOOLEAN NOT NULL DEFAULT false,
  ban_reason TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guard_id, site_id)
);
