-- v135 (verification pass 1): the Driver App's half of the launch reset runs once,
-- as the office's does. One row, written in the same transaction as the clearing:
-- asked again (the office's "the Driver App again", or a retry after an answer that
-- was lost), it says when it was done and clears nothing.
create table if not exists launch_reset_runs (
  id integer primary key default 1 check (id = 1),
  done_at timestamptz not null default now(),
  done_by text,
  cleared jsonb not null default '{}'::jsonb
);
