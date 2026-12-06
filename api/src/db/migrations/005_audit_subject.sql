-- Who an action was about, when it was about a person rather than a report.
-- For example the staff member whose shift a supervisor added, changed or removed.
ALTER TABLE audit_log ADD COLUMN subject_user_id uuid REFERENCES users(id);
CREATE INDEX audit_subject ON audit_log (subject_user_id) WHERE subject_user_id IS NOT NULL;
