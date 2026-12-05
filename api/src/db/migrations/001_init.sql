CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE agencies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE residences (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id   uuid NOT NULL REFERENCES agencies(id),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE user_role AS ENUM ('staff', 'supervisor');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id     uuid NOT NULL REFERENCES agencies(id),
  residence_id  uuid NOT NULL REFERENCES residences(id),
  role          user_role NOT NULL,
  display_name  text NOT NULL,
  -- Object ID from Microsoft Entra ID. Null for demo users that only log in through dev auth.
  entra_oid     text UNIQUE,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shifts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  CHECK (ends_at > starts_at)
);
CREATE INDEX shifts_user_time ON shifts (user_id, starts_at, ends_at);

-- Only the agency client ID and initials. Full names stay in the agency EHR.
CREATE TABLE clients (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id         uuid NOT NULL REFERENCES agencies(id),
  residence_id      uuid NOT NULL REFERENCES residences(id),
  agency_client_id  text NOT NULL,
  initials          text NOT NULL,
  UNIQUE (agency_id, agency_client_id)
);

CREATE TYPE report_status AS ENUM ('draft', 'submitted', 'returned', 'approved');

CREATE TABLE reports (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id           uuid NOT NULL REFERENCES agencies(id),
  residence_id        uuid NOT NULL REFERENCES residences(id),
  client_id           uuid NOT NULL REFERENCES clients(id),
  created_by          uuid NOT NULL REFERENCES users(id),
  status              report_status NOT NULL DEFAULT 'draft',
  -- Encrypted with the app key (see src/crypto.ts). Never stored in plain text.
  fields_enc          text NOT NULL,
  transcript_enc      text,
  return_reason_enc   text,
  suggested_level     text,
  confirmed_level     text,
  submitted_at        timestamptz,
  approved_at         timestamptz,
  approved_by         uuid REFERENCES users(id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_residence_status ON reports (residence_id, status);
CREATE INDEX reports_created_by ON reports (created_by);

-- Who did what, to which report, from where. No client details go in here.
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id),
  action      text NOT NULL,
  report_id   uuid REFERENCES reports(id),
  ip          text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_report ON audit_log (report_id);

-- The audit log is append only.
CREATE FUNCTION audit_log_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

-- Approved reports are locked at the database level, not just in the API.
CREATE FUNCTION reports_lock_approved() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'approved' THEN
    RAISE EXCEPTION 'approved reports cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reports_locked BEFORE UPDATE OR DELETE ON reports
  FOR EACH ROW EXECUTE FUNCTION reports_lock_approved();
