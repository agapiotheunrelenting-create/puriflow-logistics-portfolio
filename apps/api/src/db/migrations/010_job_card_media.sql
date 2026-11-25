-- ─────────────────────────────────────────────────────────────────────
-- Job cards were missed.
--
-- 009 moved the proof-of-delivery images off the deliveries row into
-- delivery_media, and covered deliveries only. Job cards store a
-- customer signature and a technician signature the same way, as
-- base64 TEXT on the row, for exactly the same reasons and at exactly
-- the same cost — so the fix was half a fix.
--
-- Same treatment: carry the existing ones across as bytes, leave the
-- old columns until that has been seen to be right in production, and
-- dual-write from here on.
--
-- 009's unique index covers (delivery_id, kind). A job card row has a
-- null delivery_id, and NULLs do not conflict in a unique index, so
-- that constraint does not stop a second technician signature on one
-- job card. This adds the matching one for job_card_id.
-- ─────────────────────────────────────────────────────────────────────

set local search_path = public;

create unique index if not exists delivery_media_one_per_job_card
  on delivery_media (job_card_id, kind) where job_card_id is not null;

insert into delivery_media (job_card_id, kind, content_type, bytes, byte_size, created_at)
select j.id,
       m.kind,
       coalesce(nullif(substring(m.value from 'data:([^;]+);base64,'), ''), 'image/png'),
       decode(regexp_replace(m.value, '^data:[^;]+;base64,', ''), 'base64'),
       octet_length(decode(regexp_replace(m.value, '^data:[^;]+;base64,', ''), 'base64')),
       coalesce(j.closed_at, now())
  from job_cards j
  cross join lateral (values
      ('customer-signature',   j.customer_signature),
      ('technician-signature', j.technician_signature)
  ) as m(kind, value)
 where m.value is not null and m.value <> ''
on conflict (job_card_id, kind) where job_card_id is not null do nothing;
