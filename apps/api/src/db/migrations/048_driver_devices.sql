-- One phone per login for drivers and technicians (the owner, 25 October: "the first phone keeps it; Management
-- releases it in Team logins"). The first phone to sign in holds the login; a second phone is refused in words
-- until Management releases the hold. Management logins are not held. The phone's id is one it makes for itself
-- once and keeps; a reinstalled app is a new phone to this table, and is released the same way.
create table if not exists driver_devices (
  driver_id    uuid primary key references drivers(id) on delete cascade,
  device_id    text not null,
  device_name  text not null default '',
  held_since   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
