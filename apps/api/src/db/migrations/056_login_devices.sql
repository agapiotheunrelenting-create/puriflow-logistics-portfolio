-- V91-DEV1 (the owner, 24 November 2026: "If I release for a device, I can release for that device, my device, and other
-- devices"): a driver's or technician's login on more than one device. Each device the login is used on is a row of its
-- own: approved (signs in) or waiting for Management's yes. The first device a login ever signs in on is approved by
-- itself, as before; a new one waits. Approving one never signs another out; removing one signs out that device only.
-- Every device holding a login today stays, approved since it took the login. Safe to run again.
alter table driver_devices add column if not exists id uuid not null default gen_random_uuid();
alter table driver_devices add column if not exists approved_at timestamptz;
alter table driver_devices add column if not exists approved_by_name text;
-- Taken off by Management: kept (so it waits if it asks again, never approving itself), shown only once it asks again.
alter table driver_devices add column if not exists removed_at timestamptz;
-- The device (the phone's own id) a session was signed in on: a sign-in ends the sessions of that device only.
alter table refresh_sessions add column if not exists phone_id text;
do $$
begin
  /* Once only: while the key is still the login alone (one device a login), every row is that login's approved device. */
  if (select count(*) from information_schema.key_column_usage where table_name = 'driver_devices' and constraint_name = 'driver_devices_pkey') = 1 then
    update driver_devices set approved_at = held_since where approved_at is null;
    /* Stage C (H1): under one phone a login, a driver's or technician's live session (not a worker's view) was its
       holding phone's — named so, so removing that device later signs it out. */
    update refresh_sessions s set phone_id = d.device_id from driver_devices d
     where d.driver_id = s.driver_id and not s.revoked and s.view_by is null and s.phone_id is null;
    alter table driver_devices drop constraint driver_devices_pkey;
    alter table driver_devices add constraint driver_devices_pkey primary key (driver_id, device_id);
  end if;
end $$;
create unique index if not exists driver_devices_id on driver_devices (id);

create index if not exists refresh_sessions_phone on refresh_sessions (driver_id, phone_id) where revoked = false;
