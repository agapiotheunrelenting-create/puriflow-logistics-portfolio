-- v101 (the office, 5 October: "lock future-dated orders").
--
-- An order dated for a later day opens on that day, as a rescheduled one
-- already did (023). The office sends why with the day (opensWhy), so the
-- phone says which: "Rescheduled — opens {day}" for a job moved to a later
-- day, "Opens {day}" for one planned for it. Null on every order sent
-- before v101: those were all rescheduled, and read as before.
alter table orders add column if not exists opens_why text
  check (opens_why is null or opens_why in ('rescheduled', 'planned'));
