-- Ops v192.11 (the owner, 2 November: "Passkey and opening workers view").
--
-- 1. A worker's view, opened by Management from an office device: a session of its own, read-only, for an hour,
--    that never signs the worker out of their phone (the one-phone rule holds the worker's own sign-in, not this).
--    Who opened it is kept on the session and in the management history.
-- 2. One passkey a session for Management: confirmed at sign-in (or with "Use fingerprint or PIN"), routine Team
--    logins admin does not ask again until sign-out or 12 hours. Kept on the session's row, so an update keeps it.
alter table refresh_sessions add column if not exists view_by uuid;
alter table refresh_sessions add column if not exists view_by_name text;
alter table refresh_sessions add column if not exists passkey_until timestamptz;
