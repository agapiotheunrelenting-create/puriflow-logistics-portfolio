-- Only registered devices (the owner, 14 November 2026: "There's lack of security" … the Drivers App too, "the office
-- site and the drivers' phones"), as in Ops, HR and Expansion: with the lock on, a phone or computer the app has not
-- registered cannot sign in or use a session until a one-time code from Management is typed on it, after five taps on
-- "Sorry, you don't have access." on the owner's doors photo. Only hashes are kept: the device's key lives on the
-- device (sent as X-Device-Key), and a code is shown once, when it is made. Separate from driver_devices (one phone per
-- driver's login, migration 048), which still applies.
create table if not exists app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references drivers(id) on delete set null,
  updated_at  timestamptz not null default now()
);

create table if not exists app_devices (
  id             uuid primary key default gen_random_uuid(),
  key_hash       text not null unique,
  name           text not null default '',
  kind           text not null default '',
  -- How it came in: signed in (the lock off, or a session from before it), a code from Management, the emergency code.
  via            text not null check (via in ('code', 'signed-in', 'rescue')),
  registered_by  uuid references drivers(id) on delete set null,
  registered_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  last_user_id   uuid references drivers(id) on delete set null,
  removed_at     timestamptz,
  removed_by     uuid references drivers(id) on delete set null,
  removed_why    text
);
create index if not exists app_devices_live on app_devices (last_seen_at) where removed_at is null;

create table if not exists app_device_codes (
  id            uuid primary key default gen_random_uuid(),
  code_hash     text not null unique,
  name          text not null,
  made_by       uuid not null references drivers(id) on delete cascade,
  made_at       timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  device_id     uuid references app_devices(id) on delete set null,
  cancelled_at  timestamptz
);

-- Who uses each device (a branch tablet has several), so Settings → Devices can say who has none yet.
create table if not exists app_device_users (
  device_id  uuid not null references app_devices(id) on delete cascade,
  user_id    uuid not null references drivers(id) on delete cascade,
  last_at    timestamptz not null default now(),
  primary key (device_id, user_id)
);

-- The device a session was signed in on, so removing the device signs it out too.
alter table refresh_sessions add column if not exists device_id uuid references app_devices(id) on delete set null;

-- Each code made or cancelled, each device registered or removed, the lock on and off.
create table if not exists app_device_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  who_id     uuid references drivers(id) on delete set null,
  who_name   text not null,
  action     text not null,
  device_id  uuid,
  detail     text not null default ''
);

-- It ships off.
delete from app_settings where key = 'device_gate';
