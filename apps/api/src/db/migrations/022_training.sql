-- Tutorials & training on the phone (Puriflow Logistics, v97).
--
-- The office, 1 October: "Create the same tutorial section for drivers
-- app" — the guide Puriflow Ops has had since v95: a welcome at the first
-- sign-in, a tour over the real screens, a tutorial for each section with
-- a short knowledge check, Help me, a search, and progress kept per
-- person. Progress is each worker's own; Management reads the team's.
create table if not exists training_progress (
  driver_id    uuid not null references drivers(id) on delete cascade,
  topic        text not null check (topic ~ '^[a-z0-9-]{1,40}$'),
  status       text not null check (status in ('not_started', 'started', 'in_progress', 'completed', 'skipped', 'revisited')),
  step         integer not null default 0 check (step between 0 and 99),
  steps        integer not null default 0 check (steps between 0 and 99),
  score        integer check (score between 0 and 100),
  updated_at   timestamptz not null default now(),
  completed_at timestamptz,
  primary key (driver_id, topic)
);

-- Management's own wording of a tutorial's knowledge check. No row: the
-- app's own questions.
create table if not exists training_quizzes (
  tutorial   text primary key check (tutorial ~ '^[a-z0-9-]{1,40}$'),
  questions  jsonb not null,
  updated_by uuid references drivers(id) on delete set null,
  updated_at timestamptz not null default now()
);
