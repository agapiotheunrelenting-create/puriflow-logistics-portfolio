-- v140: Erase permanently (v137) removes a test account's signed deliveries with everything else of theirs. The
-- trigger that keeps deliveries unchangeable refused that delete, so this app's part of an erase failed for any
-- customer with a delivery, and its copies stayed. Only an erase may delete one now: it marks its own transaction
-- (services/erase.ts sets puriflow.erasing for that transaction only). Every other change is refused as before.
create or replace function deliveries_immutable() returns trigger as $$
begin
  if tg_op = 'DELETE' and current_setting('puriflow.erasing', true) = 'on' then
    return old;
  end if;
  if tg_op = 'UPDATE'
     and to_jsonb(new) - 'email_sent_to' - 'email_sent_at' = to_jsonb(old) - 'email_sent_to' - 'email_sent_at' then
    return new;
  end if;
  raise exception 'deliveries records are immutable — insert a compensating record instead';
end;
$$ language plpgsql;
