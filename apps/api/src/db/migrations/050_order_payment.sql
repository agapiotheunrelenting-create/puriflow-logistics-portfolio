-- Release 13 (the owner, 12 November: "when the drivers want to see how much the customer has to pay, there isn't like a
-- dedicated table, or the invoice number and the amount is so small and hidden"): what the office says is left to pay on
-- the order's invoice when it sent the order — { invoice, due, total, state: due | paid | account, awaitingBank } — shown
-- on the phone as To pay. Null when the order has no invoice (or came from an office before this release).
alter table orders add column if not exists payment jsonb;
