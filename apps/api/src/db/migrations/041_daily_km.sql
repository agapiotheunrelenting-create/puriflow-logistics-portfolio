-- v136 (the owner, 18 October: "fuel consumption on the road … this will only work if they go on duty and the app
-- is recording their miles"): the kilometres each driver drove on duty each day, in each van, worked out from the
-- phone's positions (cleaned: services/dailyKm.ts) and kept as a total. The positions themselves still go after
-- 30 days (POPIA); the totals stay, so a month can be compared with the ones before it.
create table if not exists daily_km (
  day         date not null,
  driver_id   uuid not null references drivers(id),
  vehicle     text not null default '',
  km          numeric(10,2) not null default 0,
  fixes       integer not null default 0,
  final       boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (day, driver_id, vehicle)
);
