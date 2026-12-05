-- For answers filled from a recording: the exact words that support each one, keyed by field.
-- Encrypted like the rest of the report. An answer loses its quote once someone edits it.
ALTER TABLE reports ADD COLUMN evidence_enc text;
