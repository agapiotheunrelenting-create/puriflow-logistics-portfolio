-- POPIA: stop storing SA ID numbers (even hashed) as a login credential. Replace with a
-- non-sensitive, memorable login code (e.g. DR001, TECH001, DEMOMG1) — nothing about it
-- identifies the person the way a national ID number does, so it carries no POPIA consent
-- burden, and it survives being written on a sticky note the way an ID number shouldn't.
alter table drivers drop column id_number_hash;
alter table drivers add column login_code text;
update drivers set login_code = upper(employee_no) where login_code is null;
alter table drivers alter column login_code set not null;
alter table drivers add constraint drivers_login_code_unique unique (login_code);

-- Granular installation/service type (e.g. "Reverse Osmosis (Under-Sink RO)", "Filter
-- Replacement - Whole House"), supplied by Puriflow ops on intake. Free text, not an enum,
-- for the same reason category is: ops can introduce a new type without a migration. Shown
-- read-only on the job card — the technician doesn't pick it, ops already knows the job.
alter table orders add column service_type text;

-- Job cards are technicians' equivalent of a driver's delivery record, but unlike a delivery
-- (captured once, atomically, at the end of a stop) a job card is filled in over the course of
-- a visit — check in, work the job, possibly email the customer a progress update, check out,
-- then close it with signatures. It needs to be mutable until closed, which is why it's a
-- separate table from the immutable `deliveries`, not a bolt-on to it.
create sequence job_card_seq start 1;

create table job_cards (
  id uuid primary key default gen_random_uuid(),
  job_card_no text not null unique,
  order_id uuid not null unique references orders(id),
  technician_id uuid not null references drivers(id),
  vehicle_registration text references vehicles(registration),
  status text not null default 'open' check (status in ('open', 'in_progress', 'closed')),
  check_in_at timestamptz,
  check_out_at timestamptz,
  total_hours numeric(5,2),
  materials jsonb not null default '[]',
  job_notes text not null default '',
  signee_name text,
  customer_signature text,
  technician_signature text,
  progress_email_sent_to text,
  progress_email_sent_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger job_cards_set_updated_at before update on job_cards
  for each row execute function set_updated_at();
