-- v111 (Ops: the owner, 7 October — "what was handed over is what is billed").
--
-- The driver now records what was handed over, line by line. A bottle order's
-- own line ("18.9L Re-mineralised × 4") is the bottle count, which the phone
-- already asks for under Bottles; it must not be asked for twice. The office
-- marks that line, and it is kept here so the phone and the completion know
-- it. Null on every other line, and on every line sent before v111 (the phone
-- then reads the first line of a bottle order as the bottles, as the office
-- has always listed it).
alter table order_items add column if not exists role text
  check (role is null or role in ('bottles'));
