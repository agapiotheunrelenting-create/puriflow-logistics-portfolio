-- The original seed attached a generic "Installation pack" line to a demo installation order.
-- Nobody at Puriflow could say what it represents, so it was removed from the seed data — this
-- clears the copies already sitting in databases seeded before that change. Scoped to lines that
-- were never fulfilled, so it can't rewrite the record of a job someone actually completed.
delete from order_items
where product_name = 'Installation pack'
  and qty_delivered is null;
