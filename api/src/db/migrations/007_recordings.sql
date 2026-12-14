-- A recording sent to be processed in the background, so the phone gets an answer at once
-- and checks back for the result. Only the outcome is kept here: never the audio, the
-- transcript or any answer. On success the answers go into the report as usual, and
-- `filled` names the questions the recording answered.
CREATE TYPE recording_status AS ENUM ('processing', 'done', 'failed');

CREATE TABLE recordings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id    uuid NOT NULL REFERENCES reports(id),
  created_by   uuid NOT NULL REFERENCES users(id),
  status       recording_status NOT NULL DEFAULT 'processing',
  filled       text[],
  error_code   text,
  error_stage  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  CHECK ((status = 'processing') = (finished_at IS NULL)),
  CHECK ((status = 'failed') = (error_code IS NOT NULL))
);
CREATE INDEX recordings_report ON recordings (report_id);
