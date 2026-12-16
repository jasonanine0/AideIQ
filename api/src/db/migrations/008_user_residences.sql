-- The houses each person may sign in to. Some staff cover more than one house, so this is
-- a list, picked from at sign in. users.residence_id stays as the person's home house:
-- the one whose supervisor manages their account. The home house is always on the list.
CREATE TABLE user_residences (
  user_id       uuid NOT NULL REFERENCES users(id),
  residence_id  uuid NOT NULL REFERENCES residences(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, residence_id)
);
CREATE INDEX user_residences_residence ON user_residences (residence_id);

INSERT INTO user_residences (user_id, residence_id) SELECT id, residence_id FROM users;

-- Every way a user is added (the app, the command line, the seed, a test) gets their home
-- house on the list, so nobody can end up with no house to sign in to.
CREATE FUNCTION users_link_home_residence() RETURNS trigger AS $$
BEGIN
  INSERT INTO user_residences (user_id, residence_id) VALUES (NEW.id, NEW.residence_id)
    ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_home_residence AFTER INSERT OR UPDATE OF residence_id ON users
  FOR EACH ROW EXECUTE FUNCTION users_link_home_residence();

-- A house can only be added for a user in the same agency.
CREATE FUNCTION user_residences_same_agency() RETURNS trigger AS $$
BEGIN
  IF (SELECT agency_id FROM users WHERE id = NEW.user_id)
     IS DISTINCT FROM (SELECT agency_id FROM residences WHERE id = NEW.residence_id) THEN
    RAISE EXCEPTION 'a user can only be linked to houses in their own agency';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_residences_agency BEFORE INSERT OR UPDATE ON user_residences
  FOR EACH ROW EXECUTE FUNCTION user_residences_same_agency();

-- The home house can't be taken off the list; move the person's home house instead.
CREATE FUNCTION user_residences_keep_home() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id AND residence_id = OLD.residence_id) THEN
    RAISE EXCEPTION 'a user''s home house cannot be unlinked';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_residences_home BEFORE DELETE ON user_residences
  FOR EACH ROW EXECUTE FUNCTION user_residences_keep_home();
