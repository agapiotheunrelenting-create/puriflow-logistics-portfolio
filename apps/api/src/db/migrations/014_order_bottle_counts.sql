-- What the office asked the driver to deliver and to collect.
--
-- Only the delivery figure used to arrive — as the quantity on the order's
-- line — so the collected count always started at nought, and a run that only
-- collected empties arrived looking like a delivery of them. Null on orders
-- from before this, and on orders raised here; the screen then behaves as it
-- always has.
alter table orders
  add column bottles_to_deliver integer check (bottles_to_deliver >= 0),
  add column bottles_to_collect integer check (bottles_to_collect >= 0);
