-- Record a link's disable apart from its expiry. Disable used to write the
-- current second into expires_at and enable wrote null, so an expiry the
-- owner set did not survive a disable and enable round trip (issue #70).
--
-- A link is off while disabled_at is set or once expires_at has passed.
-- Existing rows keep their values. A link disabled before this migration
-- still carries its disable second in expires_at, which reads as an expiry
-- that passed: it stays off, and enable clears a past expiry, so it comes
-- back as before.
ALTER TABLE links ADD COLUMN disabled_at INTEGER;
