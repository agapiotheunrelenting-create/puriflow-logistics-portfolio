-- Ops v148 — THE WORKSHOP (the owner, 21 October: "Add a new role election called workshop"; it signs in to both apps).
-- 'workshop'         a Team login that repairs dispensers: on the phone, its repairs list (kept in Puriflow Ops, reached
--                    over the signed link, routes/workshop.ts) and the team chat.
-- faulty_dispenser   on a rental stop, the driver collected a faulty dispenser: the fault, and whether a working one was
--                    left. Sent to Ops with the completion, which books it in at the workshop.
alter table drivers drop constraint if exists drivers_role_check;
alter table drivers add constraint drivers_role_check check (role in ('driver', 'management', 'technician', 'coordinator', 'workshop'));
alter table deliveries add column if not exists faulty_dispenser jsonb;
