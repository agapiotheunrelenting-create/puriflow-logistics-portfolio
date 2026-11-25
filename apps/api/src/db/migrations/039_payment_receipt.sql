-- v136 (the owner, 18 October): money taken at the door by card or in cash comes with its receipt — a photo or
-- a screenshot of the slip — or, for a card, word that the card machine emailed it to the office. Kept with the
-- delivery and sent to Puriflow Ops with it, where it is the payment's receipt for the reconciliation.
alter table deliveries add column if not exists payment_receipt text;
alter table deliveries add column if not exists payment_receipt_emailed boolean not null default false;
