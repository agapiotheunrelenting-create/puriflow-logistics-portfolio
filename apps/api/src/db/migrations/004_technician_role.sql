-- Third role: technicians, scoped to Filter Service orders only (a narrow role, not a
-- driver sub-type — no round, no refills, no bottle accounting, no customer contact info).
alter table drivers drop constraint drivers_role_check;
alter table drivers add constraint drivers_role_check check (role in ('driver', 'management', 'technician'));
