-- "Couldn't deliver" (Puriflow Ops v96).
--
-- The office, 1 October: "create an option for drivers to select whether
-- delivery was fulfilled or not with a reason — the customer was not at
-- the residence, did not let us in, did not pick up the phone … we were
-- about to fulfil an order but the customer did not answer the phone to
-- open the gate for us via the security gate, so we left."
--
-- An order the driver could not deliver is 'not_delivered': off the
-- driver's to-do, back with the office (who are told, with the reason)
-- to set a new date. Sending it again makes it 'pending' once more; the
-- driver can still deliver it after all — the customer phones, the van
-- turns round — and the completion goes through as usual.
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('pending', 'in_progress', 'completed', 'cancelled', 'not_delivered'));

alter table orders add column if not exists not_delivered_reason text;
alter table orders add column if not exists not_delivered_note text;
alter table orders add column if not exists not_delivered_at timestamptz;
alter table orders add column if not exists not_delivered_by uuid references drivers(id);
-- How many times it was tried and not delivered, kept across a re-send.
alter table orders add column if not exists not_delivered_count integer not null default 0;
