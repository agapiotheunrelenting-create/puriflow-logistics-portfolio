-- v107 (Ops: the brief of 7 October, RENT-09 / REF-06 / DRV-10).
--
-- An order the office records itself (Bulk Log, Record it from the office)
-- leaves the driver's list, as a cancelled one already did, so it cannot be
-- fulfilled a second time. The order is kept, with when the office closed
-- it, so its history says "recorded by the office" rather than "cancelled".
alter table orders add column if not exists closed_by_office_at timestamptz;
