-- Technicians (and any future role without a vehicle) genuinely have no vehicle registration
-- to stamp on a delivery — the previous code papered over this with the literal string
-- 'UNKNOWN', which isn't a real row in `vehicles` and violates the foreign key. Null is the
-- honest value: "no vehicle applies to this delivery," not "an unknown vehicle."
alter table deliveries alter column vehicle_registration drop not null;
