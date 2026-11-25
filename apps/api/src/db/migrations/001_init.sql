-- Puriflow Delivery & Operations — initial schema.
-- Mirrors Backend Spec.md §2. Items 1-5 of the suggested build order (the
-- minimum viable driver app) get full read/write support; management,
-- metrics, GPS and content-label tables are included too since the
-- frontend implements those screens against this same database.

create extension if not exists pgcrypto;

create table areas (
  name text primary key,
  lat numeric not null,
  lng numeric not null,
  route_seq integer not null unique
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null,
  area text not null references areas(name),
  water_type text not null check (water_type in ('mineralised', 'alkaline')),
  monthly_quota numeric(5,2) not null default 4,
  phone text,
  email text,
  delivery_notes text not null default '',
  bottle_balance integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table drivers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  employee_no text not null unique,
  id_number_hash text not null,
  password_hash text not null,
  role text not null default 'driver' check (role in ('driver', 'management')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table vehicles (
  registration text primary key,
  description text not null default '',
  active boolean not null default true
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  customer_id uuid not null references customers(id),
  kind text not null check (kind in ('rental', 'refill', 'other')),
  type_label text not null,
  source text not null default '',
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
  has_bottles boolean not null default true,
  notes text not null default '',
  scheduled_month date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_name text not null,
  qty_ordered integer not null,
  qty_delivered integer
);

-- Immutable proof-of-delivery record. No UPDATE/DELETE from any application
-- code path (Backend Spec.md §2) — enforced with a trigger, not just convention.
create table deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders(id),
  driver_id uuid not null references drivers(id),
  driver_id_number text not null,
  vehicle_registration text not null references vehicles(registration),
  completed_at timestamptz not null default now(),
  bottles_opening integer not null,
  bottles_delivered integer not null,
  bottles_collected integer not null,
  bottles_closing integer not null,
  signee_name text not null,
  customer_signature text not null,
  driver_signature text not null,
  photo text,
  notes text not null default '',
  lat numeric,
  lng numeric,
  accuracy_m numeric,
  email_sent_to text,
  email_sent_at timestamptz
);

create function deliveries_immutable() returns trigger as $$
begin
  raise exception 'deliveries records are immutable — insert a compensating record instead';
end;
$$ language plpgsql;

create trigger deliveries_no_update before update on deliveries
  for each row execute function deliveries_immutable();
create trigger deliveries_no_delete before delete on deliveries
  for each row execute function deliveries_immutable();

create table history_entries (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id),
  order_id uuid references orders(id),
  date date not null,
  title text not null,
  detail text not null,
  balance integer
);

create table content_labels (
  key text primary key,
  value text not null,
  updated_by uuid references drivers(id),
  updated_at timestamptz not null default now()
);

create table driver_positions (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references drivers(id),
  vehicle_registration text references vehicles(registration),
  lat numeric not null,
  lng numeric not null,
  accuracy_m numeric,
  recorded_at timestamptz not null default now(),
  on_duty boolean not null default true
);
create index driver_positions_driver_time on driver_positions (driver_id, recorded_at desc);

create table refresh_sessions (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references drivers(id),
  token_hash text not null,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table login_failures (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid references drivers(id),
  ip text not null,
  occurred_at timestamptz not null default now()
);

-- Idempotency for the ops order-intake webhook (Backend Spec.md §10).
create table integration_orders (
  external_reference text primary key,
  order_id uuid references orders(id),
  received_at timestamptz not null default now(),
  raw_payload jsonb not null
);

create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger customers_set_updated_at before update on customers
  for each row execute function set_updated_at();
create trigger orders_set_updated_at before update on orders
  for each row execute function set_updated_at();
