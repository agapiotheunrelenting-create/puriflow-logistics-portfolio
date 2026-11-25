-- v113 (CHAT-01): a field login's home branch, set by Management on Team
-- logins. The team chat offers "All" and the person's own branch; the
-- office server enforces it (Puriflow Ops, routes/fieldChat.ts). Empty is
-- no branch yet: All only. Management's own login reads every branch.
alter table drivers add column if not exists branch text;
