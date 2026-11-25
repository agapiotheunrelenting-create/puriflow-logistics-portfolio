-- The six delivery rounds, before anything refers to them.
--
-- 008_ops_integration maps suburbs onto these rounds with a foreign key, but
-- until now the rounds were only ever written by the seed — which runs AFTER
-- the migrations. A database that already existed had them from an earlier
-- seed, so this never showed; a brand-new one (a fresh Render database, or a
-- restore into an empty one) stopped at 008 and the API never started.
--
-- Same names and positions as SEED_AREAS; the seed still upserts them, so the
-- two cannot disagree. Sorted before 008 on purpose ("007_5" < "007_d").
insert into areas (name, lat, lng, route_seq) values
  ('Dainfern / Fourways', -25.995, 27.99, 1),
  ('Douglasdale', -26.025, 27.98, 2),
  ('Bryanston', -26.05, 28.02, 3),
  ('Ferndale / Randburg', -26.094, 28.0, 4),
  ('Sandton', -26.107, 28.057, 5),
  ('Rivonia', -26.057, 28.06, 6)
on conflict (name) do nothing;
