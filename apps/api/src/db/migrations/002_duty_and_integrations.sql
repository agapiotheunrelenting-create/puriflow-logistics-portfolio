-- On-duty state (drives the management tracking view) and order-intake support.

create table driver_duty (
  driver_id uuid primary key references drivers(id),
  on_duty boolean not null default false,
  vehicle_registration text references vehicles(registration),
  since timestamptz not null default now()
);

alter table customers add column external_id text unique;

create table order_intake_exceptions (
  id uuid primary key default gen_random_uuid(),
  external_reference text not null,
  reason text not null,
  raw_payload jsonb not null,
  received_at timestamptz not null default now(),
  resolved boolean not null default false
);
