-- ─────────────────────────────────────────────────────────────────────
-- The key I left off my own column.
--
-- 009 added delivery_media with delivery_id properly referenced and
-- job_card_id as a bare uuid. 010 then started writing job card
-- signatures into it. So the newest table in this schema has one
-- column pointing at real rows and one pointing at nothing in
-- particular — and proof of a technician's visit is exactly the record
-- that has to still resolve in two years when somebody disputes it.
--
-- ON DELETE CASCADE here, unlike the ops side's RESTRICT, because this
-- is the same relationship delivery_id already has: the media belongs
-- to the job card and has no meaning without it. Deleting a job card
-- is not something the app does; if it ever happened, leaving its
-- signatures behind as unreachable rows would be worse than removing
-- them with it.
--
-- Checked before writing this: zero orphan rows, so it cannot fail on
-- existing data.
-- ─────────────────────────────────────────────────────────────────────

alter table delivery_media
  add constraint delivery_media_job_card_fk foreign key (job_card_id)
    references job_cards(id) on delete cascade;
