-- Four things from the office, 27 September: money taken at the door,
-- the van's bottle count in and out, push notifications, and the
-- driver's end-of-day summary.

-- 1. Money the driver took at the door, on the delivery record itself
--    (immutable with the rest of it: what was taken is what was signed
--    for). The office's account gets it through the completion.
alter table deliveries
  add column payment_amount numeric(12,2),
  add column payment_method text,
  add column payment_reference text;

-- 2. What the driver loaded in the morning and brought back at night,
--    per container and water. The office's bottle stock moves on these.
create table van_counts (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references drivers(id),
  kind text not null check (kind in ('van-load', 'van-return')),
  branch text not null,
  vehicle_registration text,
  lines jsonb not null,
  counted_at timestamptz not null default now()
);
create index van_counts_driver_day on van_counts (driver_id, counted_at desc);

-- 3. Web push. The server makes its own key pair the first time it
--    starts and keeps it here — it never travels through chat or a
--    Render variable. Each phone that turns notifications on leaves
--    its subscription; a subscription the browser has dropped is
--    deleted the first time a send says so.
create table push_keys (
  id integer primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references drivers(id),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_error text
);
create index push_subscriptions_driver on push_subscriptions (driver_id);

-- 4. The day's summary as it was sent to the office, so going off duty
--    twice in a day (lunch, a second run) sends a second one only when
--    the figures changed.
create table day_summaries (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references drivers(id),
  day date not null,
  summary jsonb not null,
  sent_at timestamptz not null default now()
);
create index day_summaries_driver_day on day_summaries (driver_id, day, sent_at desc);
