-- ─────────────────────────────────────────────────────────────────────
-- The parts on a job card, and which of them the technician did.
--
-- A filter service or an installation raised in Puriflow Ops is a list
-- of parts: what to replace, or what to fit. Until now each part arrived
-- as a plain order line and the technician's only record of it was the
-- free-text materials table — so the office could not tell which parts
-- were actually done, and a filter's status could not move on the
-- technician's word.
--
--   order_items.ref        the office's own key for the part. Travels
--                          back with the answer, so a part is matched
--                          by its key, never by its wording.
--   order_items.position   the order the office listed the parts in,
--                          so the tick list reads the way it was raised.
--   job_cards.parts_done   the order_items the technician ticked. Set
--                          while the card is open; read, with the ref,
--                          into the completion sent back to Ops.
-- ─────────────────────────────────────────────────────────────────────

alter table order_items add column if not exists ref text;
alter table order_items add column if not exists position integer;
alter table job_cards add column if not exists parts_done uuid[] not null default '{}';
