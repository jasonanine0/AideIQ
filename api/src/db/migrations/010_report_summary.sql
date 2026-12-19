-- A few answers kept in plain columns next to the encrypted report, so counts and the pilot
-- numbers can be worked out in SQL without decrypting every report. Only answers that say
-- nothing about who was involved: the incident type (only when it is one of the fixed list,
-- since the column must never carry free text), the incident date and the Circular #14 code.
-- The house, status, levels and send and approval times were already plain.
ALTER TABLE reports
  ADD COLUMN incident_type   text,
  ADD COLUMN incident_date   date,
  ADD COLUMN ddd_code        text,
  -- False for reports written before these columns existed. The API fills those in at start
  -- up, since only it holds the key to read them (see src/reports/summary.ts).
  ADD COLUMN summary_filled  boolean NOT NULL DEFAULT false;

ALTER TABLE reports ADD CONSTRAINT reports_ddd_code_format CHECK (ddd_code ~ '^[A-Z]{2}[0-9]{3}$');

CREATE INDEX reports_residence_incident_date ON reports (residence_id, incident_date);

-- Approved reports still never change, with one exception: a report approved before these
-- columns existed may have them filled in once, and nothing else on the row may change in
-- the same update. Every column but the summary is compared, so this can't be used to edit
-- an approved report.
CREATE OR REPLACE FUNCTION reports_lock_approved() RETURNS trigger AS $$
DECLARE
  summary constant text[] := ARRAY['incident_type', 'incident_date', 'ddd_code', 'summary_filled'];
BEGIN
  IF OLD.status = 'approved' THEN
    IF TG_OP = 'UPDATE' AND NOT OLD.summary_filled AND NEW.summary_filled
       AND (to_jsonb(NEW) - summary) = (to_jsonb(OLD) - summary) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'approved reports cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
