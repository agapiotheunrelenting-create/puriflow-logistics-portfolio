-- v136 (the owner, 18 October), as in Puriflow Ops:
--   drivers.email     each login's own address, asked for before first use, so a forgotten password is reset by it;
--   driver_passkeys   a manager's passkey: fingerprint, face or PIN on their own device in place of typing the
--                     authorisation code (only the public half is kept);
--   undertakings      the confidentiality undertaking each login signs before first use, once per version, with
--                     the exact words signed;
--   password_resets   a code sent to that email: kept hashed, good for 30 minutes and five tries, used once.
alter table drivers add column if not exists email text;
create unique index if not exists drivers_email on drivers (lower(email)) where email is not null;

create table if not exists driver_passkeys (
  id            text primary key,
  driver_id     uuid not null references drivers(id) on delete cascade,
  public_key    bytea not null,
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  name          text not null,
  rp_id         text not null,
  device_type   text,
  backed_up     boolean,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index if not exists driver_passkeys_driver on driver_passkeys (driver_id);

create table if not exists undertakings (
  id          uuid primary key default gen_random_uuid(),
  driver_id   uuid not null references drivers(id) on delete cascade,
  version     text not null,
  full_name   text not null,
  signature   text not null check (signature like 'data:image/png;base64,%'),
  words       text not null,
  signed_at   timestamptz not null default now(),
  unique (driver_id, version)
);

create table if not exists password_resets (
  id          uuid primary key default gen_random_uuid(),
  driver_id   uuid not null references drivers(id) on delete cascade,
  code_hash   text not null,
  expires_at  timestamptz not null,
  tries       integer not null default 0,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists password_resets_driver on password_resets (driver_id, created_at desc);
