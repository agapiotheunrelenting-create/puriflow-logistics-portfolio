-- v219.8 (P1-8, the owner's package of 14 November, Part 1 §8: "Drivers must be able to submit extra-hours requests;
-- Ops must have a receiving, approval/rejection and response mechanism, with notifications and resulting
-- access/availability changes where required"). A driver or technician outside the sign-in hours asks for time
-- (30 minutes, 1 hour or 2 hours, with why); Management answers in Puriflow Ops, as for the office's after-hours time
-- (Ops v93); while a yes runs, this login may sign in and work. The rules are the office's own: answered within 30
-- minutes or it lapses; three asks in twelve hours; the time runs from the answer, or from the close when asked before
-- it; Management may end it early. Safe to run again.
create table if not exists extra_time (
  id              uuid primary key default gen_random_uuid(),
  driver_id       uuid not null references drivers(id),
  minutes         integer not null check (minutes in (30, 60, 120)),
  reason          text not null check (length(btrim(reason)) between 3 and 300),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled', 'ended')),
  token_hash      text not null,
  requested_at    timestamptz not null default now(),
  answered_at     timestamptz,
  answered_name   text,
  answer_note     text,
  granted_minutes integer,
  expires_at      timestamptz,
  ended_at        timestamptz
);
create index if not exists extra_time_driver on extra_time (driver_id, requested_at desc);
