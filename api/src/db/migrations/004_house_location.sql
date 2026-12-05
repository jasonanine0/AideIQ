-- Where each house is, so staff can only use the app on site, like a time clock geofence.
-- No location set means no location check for that house.
ALTER TABLE residences
  ADD COLUMN latitude          double precision CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN longitude         double precision CHECK (longitude BETWEEN -180 AND 180),
  ADD COLUMN geofence_radius_m integer NOT NULL DEFAULT 150 CHECK (geofence_radius_m BETWEEN 50 AND 2000),
  ADD CONSTRAINT residences_location_pair CHECK ((latitude IS NULL) = (longitude IS NULL));
