-- v219.8 (SB218-O5, Ops; the owner's answer of 15 November: the paid dispenser service at the customer is "the
-- technician's"). Ops sends the job with the dispenser checklist — its keys, its labels and the words the customer signs
-- (orders.dispenser_check) — so the phone never words them itself. The technician answers each check (Pass, Fail, Not
-- applicable; a note on a Fail) on the job card (job_cards.dispenser_answers), and the customer signs that they were told
-- of a Fail (job_cards.told_of_fail). The completion sends both back to Ops. Safe to run again.
alter table orders add column if not exists dispenser_check jsonb;
alter table job_cards add column if not exists dispenser_answers jsonb;
alter table job_cards add column if not exists told_of_fail boolean;
