-- v114: FUEL CONSUMPTION (the owner, 8 October: "drivers record fuel on the
-- Driver App … each slip or inputted amount will come back to the ops
-- expense side").
--
-- A driver (or a technician who drives) records each fill-up: the van, the
-- litres, the rands, the odometer, and a photo of the slip. It is kept here
-- until Puriflow Ops has it — Ops files it under Expenses as Fuel, once,
-- by this row's id — and the photo is let go once it has arrived there.
create table if not exists fuel_entries (
  id            uuid primary key,
  driver_id     uuid not null references drivers(id),
  driver_name   text not null,
  branch        text not null,
  vehicle       text not null,
  filled_on     date not null,
  litres        numeric(10,2) not null check (litres > 0),
  amount        numeric(12,2) not null check (amount > 0),
  odometer      integer not null check (odometer >= 0),
  station       text not null default '',
  slip          text,
  had_slip      boolean not null default false,
  sent_at       timestamptz,
  ops_ref       text,
  last_error    text,
  created_at    timestamptz not null default now()
);
create index if not exists fuel_entries_driver on fuel_entries (driver_id, created_at desc);
create index if not exists fuel_entries_vehicle on fuel_entries (vehicle, odometer desc);
