-- v105: the Warehouse Coordinator. They work from the store and go with
-- the drivers to the Warehouse to count it: signed in to this app there,
-- they count the shelf on their phone and it goes to Puriflow Inventory's
-- Stock count (Warehouse) in Puriflow Ops. Added in Settings → Team logins.
alter table drivers drop constraint if exists drivers_role_check;
alter table drivers add constraint drivers_role_check check (role in ('driver', 'management', 'technician', 'coordinator'));
