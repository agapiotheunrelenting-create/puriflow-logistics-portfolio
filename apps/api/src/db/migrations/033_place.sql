-- v132: WHERE A CUSTOMER IS, AS THE OFFICE READS IT (the owner, 14 October:
-- "on the driver's app the area needs to be specific: Fourways / Lonehill,
-- Randburg / Ferndale, Randburg / Boskruin").
--
-- Ops now sends place, "Region / Suburb" from the office's own list of
-- areas, with each customer. It is shown on every stop, and the round is
-- filed by its suburb first, then its region, then the Ops area as before
-- (routes/integrations.ts). North Riding goes with Douglasdale, as the
-- office runs it; places past the six rounds are "Further out", ordered
-- after them and before Unrouted.
alter table customers add column if not exists place text;

insert into areas (name, lat, lng, route_seq)
  select 'Further out', -26.2041, 28.0473, 98
  where not exists (select 1 from areas where name = 'Further out' or route_seq = 98);

insert into suburb_routes (suburb, area) values
  ('North Riding', 'Douglasdale'),
  ('Witkoppen', 'Dainfern / Fourways'),
  ('Paulshof', 'Rivonia'),
  ('Woodmead', 'Rivonia'),
  ('Roodepoort', 'Ferndale / Randburg'),
  ('Johannesburg North', 'Sandton')
on conflict (suburb) do nothing;

insert into suburb_routes (suburb, area)
  select r, 'Further out' from unnest(array[
    'Johannesburg', 'Johannesburg South', 'Johannesburg East', 'Alberton', 'Bedfordview', 'Edenvale',
    'Benoni', 'Boksburg', 'Germiston', 'Kempton Park', 'Modderfontein', 'Krugersdorp', 'Muldersdrift',
    'Randfontein', 'Soweto', 'Springs', 'Vaal', 'East Rand', 'West Rand'
  ]) as r
  where exists (select 1 from areas where name = 'Further out')
on conflict (suburb) do nothing;
