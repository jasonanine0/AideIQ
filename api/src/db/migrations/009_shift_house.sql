-- Each shift is at one house. For staff who cover more than one, a shift at Maple lets them
-- sign in to Maple, not Birch. Every shift so far was at the person's home house.
ALTER TABLE shifts ADD COLUMN residence_id uuid REFERENCES residences(id);
UPDATE shifts s SET residence_id = u.residence_id FROM users u WHERE u.id = s.user_id;

-- A shift saved without a house (the seed, the command line, older tests) is at the home house.
-- And a shift can only be at a house the person is set up for, so a typo or a stale id can't
-- quietly let someone sign in somewhere new.
CREATE FUNCTION shifts_check_house() RETURNS trigger AS $$
BEGIN
  IF NEW.residence_id IS NULL THEN
    SELECT residence_id INTO NEW.residence_id FROM users WHERE id = NEW.user_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM user_residences WHERE user_id = NEW.user_id AND residence_id = NEW.residence_id) THEN
    RAISE EXCEPTION 'a shift can only be at a house the person is set up for';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER shifts_house BEFORE INSERT OR UPDATE OF user_id, residence_id ON shifts
  FOR EACH ROW EXECUTE FUNCTION shifts_check_house();

ALTER TABLE shifts ALTER COLUMN residence_id SET NOT NULL;
CREATE INDEX shifts_residence_time ON shifts (residence_id, starts_at, ends_at);
