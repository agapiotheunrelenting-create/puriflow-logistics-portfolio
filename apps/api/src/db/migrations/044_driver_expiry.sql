-- v143 (the owner, 20 October: "Ops Fleet; Management told; driver sees own"): each driver's licence and PrDP
-- expiry, kept in Puriflow Ops (Settings → Fleet & routes) and sent here, so the driver sees their own on Account.
-- Nothing is blocked by an expired date: the phone says so in red.
create table if not exists driver_expiry (
  driver_id        uuid primary key references drivers(id) on delete cascade,
  licence_expires  date,
  prdp_expires     date,
  updated_at       timestamptz not null default now()
);
