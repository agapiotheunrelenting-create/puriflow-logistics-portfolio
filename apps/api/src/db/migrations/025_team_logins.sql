-- v99 (the office's brief of 4 October, §11): drivers, technicians and
-- managers are added, renamed and switched off in the app, under
-- Settings → Team logins, rather than by changing the list in the code.
--
-- A login added or edited there is the app's to keep: the seed, which
-- runs at every start and puts the coded logins' names and codes back as
-- the code lists them, leaves such a login alone from then on (db/seed.ts).
alter table drivers add column if not exists managed_in_app_at timestamptz;
