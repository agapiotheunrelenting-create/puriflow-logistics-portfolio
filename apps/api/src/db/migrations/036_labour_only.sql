-- v135 (the owner, 17 October): a water treatment service with the customer's
-- own filters — labour only; the technician takes nothing from stock. Set by
-- the office on the job card it sends (Puriflow Ops → the service order).
alter table orders add column if not exists labour_only boolean not null default false;
