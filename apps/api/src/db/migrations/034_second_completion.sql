-- v132: ONE JOB, ONE DRIVER (the owner, 14 October). A job sent to nobody is on
-- every driver's phone; once one driver signs for it, a second driver's
-- completion used to be answered "done" (200) and thrown away, so whatever
-- that driver really handed over was recorded nowhere. It is now refused
-- ("Handled by Thabo at 10:42"), kept here as it was signed, and the office
-- is told to check it with both drivers.
create table if not exists second_completions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  driver_id uuid not null references drivers(id),
  handled_by_driver_id uuid references drivers(id),
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists second_completions_order on second_completions (order_id);
