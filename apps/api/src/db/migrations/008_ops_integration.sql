-- ─────────────────────────────────────────────────────────────────────
-- Ops integration: fulfilment, suburb routing, balance ownership and
-- password rotation metadata.
--
-- Four changes, all driven by the same thing: Puriflow Ops becoming the
-- office system of record while this app stays the record of what
-- actually happened on the road.
-- ─────────────────────────────────────────────────────────────────────

-- 1. Delivery or collection.
--    Branded water in particular is delivered to some customers and
--    collected from the plant by others, and the office decides which.
--    Without this the app cannot tell a driver "this one is not yours,
--    the customer is fetching it", so a collection order sat on the
--    round looking like a delivery nobody had done.
--    'deliver' is the default because every order that existed before
--    this column was one.
alter table orders
  add column fulfilment text not null default 'deliver'
    check (fulfilment in ('deliver', 'collect'));

-- 2. Suburb → route area.
--    Ops knows ~36 suburbs because that is how DELIVERY IS PRICED.
--    This app knows 6 areas because that is how A ROUND IS ORDERED.
--    They are different questions with the same word for an answer, so
--    the mapping is data rather than a guess at sync time. An unmapped
--    suburb lands in 'Unrouted' for the office to place, which is the
--    same principle as the intake exceptions queue: never reject, never
--    silently invent, always park it where somebody will see it.
insert into areas (name, lat, lng, route_seq)
  values ('Unrouted', -26.0249, 28.0122, 99)
  on conflict (name) do nothing;

create table suburb_routes (
  suburb text primary key,
  area text not null references areas(name),
  created_at timestamptz not null default now()
);

-- The suburbs Ops prices today, mapped onto the six real rounds.
insert into suburb_routes (suburb, area) values
  ('Fourways', 'Dainfern / Fourways'),
  ('Dainfern', 'Dainfern / Fourways'),
  ('Broadacres', 'Dainfern / Fourways'),
  ('Craigavon', 'Dainfern / Fourways'),
  ('Kengies', 'Dainfern / Fourways'),
  ('Riversands', 'Dainfern / Fourways'),
  ('Lonehill', 'Douglasdale'),
  ('Douglasdale', 'Douglasdale'),
  ('Noordhang', 'Douglasdale'),
  ('Bryanston', 'Bryanston'),
  ('Kyalami', 'Bryanston'),
  ('Beverley', 'Bryanston'),
  ('Randburg', 'Ferndale / Randburg'),
  ('Randpark Ridge', 'Ferndale / Randburg'),
  ('Jukskei Park', 'Ferndale / Randburg'),
  ('Ferndale', 'Ferndale / Randburg'),
  ('Sandton', 'Sandton'),
  ('Hyde Park', 'Sandton'),
  ('Morningside', 'Sandton'),
  ('Dunkeld', 'Sandton'),
  ('Rivonia', 'Rivonia'),
  ('Sunninghill', 'Rivonia'),
  ('Waterfall', 'Rivonia'),
  ('Midrand', 'Rivonia')
on conflict (suburb) do nothing;

-- 3. Who owns the bottle balance.
--    Ops does. It is the only place that sees EVERY movement: a driver's
--    run, a walk-in, a supervisor override, a bulk log. This app sees
--    only its own deliveries, so if it owned the figure every
--    office-recorded movement would quietly vanish from it.
--
--    What this app still does is move the number optimistically when a
--    driver completes a job, so the next stop reads correctly without
--    waiting for a sync. `balance_synced_at` records the last time Ops
--    asserted the authoritative value; anything after that timestamp is
--    this app's own arithmetic, and Ops overwrites it on the next push.
alter table customers
  add column balance_synced_at timestamptz,
  add column balance_source text not null default 'driver-app'
    check (balance_source in ('driver-app', 'ops'));

-- 4. Password rotation.
--    Only the bcrypt hash is stored and that is deliberate — a password
--    cannot be read back out, by management or by anyone else. What
--    management can do is SET a new one and see it at that moment. These
--    columns are the audit trail for that: who changed it and when,
--    never what it was.
alter table drivers
  add column password_changed_at timestamptz,
  add column password_set_by uuid references drivers(id);
