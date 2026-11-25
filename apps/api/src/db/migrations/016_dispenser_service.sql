-- The free dispenser service, every three months on a rental.
--
-- Both of the office's proposals promise it; nothing tracked it. The
-- office decides when one is due and sends the month's exchange marked
-- for it. The driver sees it on the run sheet and on the delivery, and
-- ticks it when done; the completion tells the office, which records it
-- on the account.
alter table orders
  add column dispenser_service_due boolean not null default false;

-- What the driver said: true done, false not done, null not asked
-- (every delivery that was not marked for it).
alter table deliveries
  add column dispenser_serviced boolean;
