-- v107 (Ops: the brief of 7 October, RENT-04/05/06).
--
-- A rental's contract bottles are placed with the customer, not owed (023).
-- `bottles_to_place` is what a visit that collects nothing may place. From
-- v107 the office also sends what a visit that ALSO collects may place: a
-- subscription added after the first swap still places its bottles ("a
-- second subscription's 4 bottles are a placement"). Null on every order
-- sent before: such a visit placed nothing, and still reads that way.
alter table orders add column if not exists bottles_to_place_swap integer
  check (bottles_to_place_swap is null or bottles_to_place_swap >= 0);
