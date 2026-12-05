-- Email and password sign in, run by AideIQ itself. Microsoft Entra can still be used instead.
ALTER TABLE users
  ADD COLUMN email          text,
  ADD COLUMN password_hash  text,
  ADD COLUMN failed_logins  integer NOT NULL DEFAULT 0,
  ADD COLUMN locked_until   timestamptz;

CREATE UNIQUE INDEX users_email ON users (lower(email)) WHERE email IS NOT NULL;
