-- A copy of the report each time staff send it and each time a supervisor sends it back,
-- so after a send back the supervisor can see exactly what staff changed. Encrypted like
-- the report itself. A send back also keeps its note here, since the report's own
-- return_reason is cleared when staff send it again.
CREATE TYPE report_version_kind AS ENUM ('sent', 'returned');

CREATE TABLE report_versions (
  id              bigserial PRIMARY KEY,
  report_id       uuid NOT NULL REFERENCES reports(id),
  kind            report_version_kind NOT NULL,
  by_user         uuid NOT NULL REFERENCES users(id),
  at              timestamptz NOT NULL DEFAULT now(),
  fields_enc      text NOT NULL,
  transcript_enc  text,
  reason_enc      text,
  CHECK ((kind = 'returned') = (reason_enc IS NOT NULL))
);
CREATE INDEX report_versions_report ON report_versions (report_id, id);

-- History is only ever added to, like the audit log.
CREATE FUNCTION report_versions_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'report history is append only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER report_versions_no_update BEFORE UPDATE OR DELETE ON report_versions
  FOR EACH ROW EXECUTE FUNCTION report_versions_immutable();
