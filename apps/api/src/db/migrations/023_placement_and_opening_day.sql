-- v99 (the office, 1 and 4 October).
--
-- 1. A rental's first deliveries place the contract's bottles with the
--    customer; the customer holds those under the contract and does not
--    owe them. The office sends how many bottles this visit places
--    (bottles.place) and the phone closes the visit on the same figure the
--    office will: opening + delivered − placed − collected. Null on every
--    order that places nothing, and on every order sent before v99.
--
-- 2. An order the office rescheduled to a later day opens on that day
--    (opensOn). Until then the phone shows it greyed, "Rescheduled — opens
--    {day}", and the server refuses a completion. Null: open now.
alter table orders
  add column if not exists bottles_to_place integer check (bottles_to_place >= 0),
  add column if not exists opens_on date;
