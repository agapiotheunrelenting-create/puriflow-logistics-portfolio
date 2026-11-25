-- v140 (the owner, 19 October): Team logins are the owner's alone; the owner sees passwords here too; a switched-off
-- login can be deleted permanently.
--   is_owner   marked once, by the login that unlocks Team logins with the authorisation code and says "This is my login".
--   erased_at  a deleted login that did work for customers who stay: the row stays (their deliveries and job cards keep
--              the name as signed), the login does not — no code, no password, on no list.
alter table drivers add column if not exists is_owner boolean not null default false;
alter table drivers add column if not exists erased_at timestamptz;
create unique index if not exists drivers_one_owner on drivers ((true)) where is_owner;

-- The sealed copy of each login's password, as the office keeps it (AES-256-GCM under PASSWORD_VAULT_KEY; never readable here
-- without the key, and opened only for the owner, with a passkey).
create table if not exists password_vault (
  driver_id uuid primary key references drivers(id) on delete cascade,
  sealed text not null,
  how text not null,
  set_at timestamptz not null default now()
);
-- Every time the owner looks at one.
create table if not exists password_vault_views (
  id bigserial primary key,
  viewer_id uuid references drivers(id) on delete set null,
  driver_id uuid references drivers(id) on delete cascade,
  at timestamptz not null default now()
);
