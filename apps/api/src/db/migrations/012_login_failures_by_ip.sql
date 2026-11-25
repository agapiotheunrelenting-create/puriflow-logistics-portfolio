-- ─────────────────────────────────────────────────────────────────────
-- The index the per-address failure count needs.
--
-- login_failures already had one on (driver_id, occurred_at desc), but
-- the lockout query asked
--
--   where (driver_id = $1 or ip = $2)
--
-- and an OR across two columns cannot use a single-column index, so
-- every sign-in scanned the whole table. That costs nothing today and
-- grows for ever, because nothing prunes the table.
--
-- The lockout is now two separate counts — one per account, one per
-- address — so each can use its own index. This is the second one.
-- ─────────────────────────────────────────────────────────────────────

create index if not exists login_failures_by_ip
  on login_failures (ip, occurred_at desc);
