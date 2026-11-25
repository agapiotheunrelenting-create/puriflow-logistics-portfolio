-- ─────────────────────────────────────────────────────────────────────
-- Indexes, and getting the images out of the row.
--
-- ── Indexes ──────────────────────────────────────────────────────────
-- The schema shipped with exactly one, on driver_positions. Every other
-- lookup — a driver's run sheet, an order by reference, a customer by
-- area, an open job card — was a sequential scan. On a few hundred rows
-- nobody notices; a year of deliveries is when it starts being noticed,
-- and by then it is noticed during a shift.
--
-- Each one below is a query the app actually makes, not a guess. Where
-- a query only ever asks about live work, the index is partial, so it
-- stays small no matter how much history accumulates behind it.
--
-- ── Images ───────────────────────────────────────────────────────────
-- A signature and a proof-of-delivery photo were stored as base64 TEXT
-- on the deliveries row. Three costs, all of them real:
--
--   Base64 is a third larger than the bytes it encodes.
--   Postgres pushes a large value to TOAST storage, so reading the
--   delivery to answer "how many bottles" fetches from two places.
--   Every backup carries every image, forever.
--
-- The honest fix is object storage, and that means another service and
-- another bill. This does the part that costs nothing: the images move
-- to a table of their own, as bytea rather than base64, so the hot
-- queries never touch them and a backup of the delivery book is a
-- backup of the delivery book. If the volume ever justifies S3 or R2,
-- delivery_media is the one table to move and nothing else changes.
--
-- Nothing is thrown away: the existing base64 is decoded across, and
-- the old columns stay until that has been seen to be right in
-- production. Dropping them is a later migration, deliberately.
-- ─────────────────────────────────────────────────────────────────────

-- ── Orders ───────────────────────────────────────────────────────────
create index if not exists orders_status_kind on orders (status, kind);
create index if not exists orders_customer on orders (customer_id);
-- The run sheet: open work, in the order it is worked.
create index if not exists orders_open_work on orders (kind, category, created_at)
  where status <> 'completed';

-- ── Customers ────────────────────────────────────────────────────────
create index if not exists customers_area on customers (area) where active;
create index if not exists customers_name on customers (lower(name));

-- ── Deliveries ───────────────────────────────────────────────────────
create index if not exists deliveries_driver_time on deliveries (driver_id, completed_at desc);
create index if not exists deliveries_completed on deliveries (completed_at desc);

-- ── Sessions ─────────────────────────────────────────────────────────
-- Looked up on every token refresh and revoked in bulk on a password
-- change, both by driver.
create index if not exists refresh_sessions_live on refresh_sessions (driver_id)
  where not revoked;
create index if not exists refresh_sessions_token on refresh_sessions (token_hash);

-- Read on every failed sign-in to decide whether an account is locked.
create index if not exists login_failures_recent on login_failures (driver_id, occurred_at desc);

-- ── Media, out of the row ────────────────────────────────────────────
create table if not exists delivery_media (
  id           uuid primary key default gen_random_uuid(),
  delivery_id  uuid references deliveries(id) on delete cascade,
  job_card_id  uuid,
  kind         text not null check (kind in
                 ('customer-signature', 'driver-signature', 'technician-signature', 'photo')),
  content_type text not null default 'image/png',
  bytes        bytea not null,
  byte_size    integer not null,
  created_at   timestamptz not null default now(),
  -- One of each kind per delivery. A second customer signature on one
  -- delivery is a bug, not a second signature.
  unique (delivery_id, kind)
);
create index if not exists delivery_media_delivery on delivery_media (delivery_id);
create index if not exists delivery_media_job_card on delivery_media (job_card_id)
  where job_card_id is not null;

-- Carry across what is already stored. decode() of a data: URL's payload
-- only — the "data:image/png;base64," prefix is not part of the image.
insert into delivery_media (delivery_id, kind, content_type, bytes, byte_size, created_at)
select d.id,
       m.kind,
       coalesce(nullif(substring(m.value from 'data:([^;]+);base64,'), ''), 'image/png'),
       decode(regexp_replace(m.value, '^data:[^;]+;base64,', ''), 'base64'),
       octet_length(decode(regexp_replace(m.value, '^data:[^;]+;base64,', ''), 'base64')),
       d.completed_at
  from deliveries d
  cross join lateral (values
      ('customer-signature', d.customer_signature),
      ('driver-signature',   d.driver_signature),
      ('photo',              d.photo)
  ) as m(kind, value)
 where m.value is not null and m.value <> ''
on conflict (delivery_id, kind) do nothing;
