-- A delivery record is immutable: what was signed for is what stands.
-- Marking that its delivery note was e-mailed, and to whom, is not a
-- change to that record — but the trigger refused it, so the note was
-- sent and the request then failed with 409 (audit 2, F-DRV-10). The
-- two e-mail columns may change; nothing else may.
create or replace function deliveries_immutable() returns trigger as $$
begin
  if tg_op = 'UPDATE'
     and to_jsonb(new) - 'email_sent_to' - 'email_sent_at' = to_jsonb(old) - 'email_sent_to' - 'email_sent_at' then
    return new;
  end if;
  raise exception 'deliveries records are immutable — insert a compensating record instead';
end;
$$ language plpgsql;
