-- Three decisions from the office, 25 September.
--
-- 1. A password reset in Settings → Passwords lasts.
--    The seed runs on every start and wrote each login's Render password
--    over whatever a manager had reset. It now remembers, as a one-way
--    hash, the Render value it last saw for each login, and sets the
--    password again only when that value is deliberately changed in
--    Render (or for a login that is new). The value itself is never
--    stored: only a bcrypt hash of it, like the password.
alter table drivers
  add column seed_password_hash text;

-- 2. A job reaches the technician it is for.
--    The office chooses a technician for each filter service and
--    installation, but the name never left the office: every technician
--    saw every job. The name now travels with the order, and matches a
--    login by name. No match (or no name) leaves the job for everyone.
alter table orders
  add column assigned_name text,
  add column assigned_driver_id uuid references drivers(id);
create index orders_assigned_driver on orders (assigned_driver_id) where assigned_driver_id is not null;

-- 3. What the office is told, kept until it has heard.
--    A reset in the Driver App is reported to the office's Notifications.
--    Written here first and sent after, so an office server that is
--    restarting when the reset happens still hears of it: the callback
--    sweep sends whatever is still waiting.
create table ops_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  attempts integer not null default 0,
  last_error text
);
create index ops_events_waiting on ops_events (created_at) where delivered_at is null;
