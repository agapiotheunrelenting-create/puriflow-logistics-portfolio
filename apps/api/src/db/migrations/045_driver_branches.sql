-- The owner, 21 October: "Fourways for Demo Person 37 and Ferndale for Demo Person 43" — each driver's home branch, as
-- Management sets it on Team logins (migration 031). Fourways is Dainfern (migration 020). Found by the
-- login code the seed gives them (seed.ts: Demo Person 37 DEMODR2, Demo Person 43 DEMODR3) or by name; a login that is
-- not there changes nothing.
update drivers set branch = 'Dainfern'
 where role = 'driver' and erased_at is null and (upper(login_code) = 'DEMODR2' or lower(name) like 'simphiwe%');
update drivers set branch = 'Ferndale'
 where role = 'driver' and erased_at is null and (upper(login_code) = 'DEMODR3' or lower(name) like 'justice%');
