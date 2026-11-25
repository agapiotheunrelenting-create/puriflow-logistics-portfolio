-- V10.1 CO-1 (the owner, 23 November 2026: the call-out card built for the customer's systems, water source and the
-- visit's purpose; spec docs/v10/planning technician field workflow in Puriflow Ops): the brief the office booked
-- (purpose, systems, water source, symptoms, its words) and the customer's history sent with it (systems, past visits,
-- earlier open findings), on the order; the technician's answers on the job card (template name and version kept with
-- them). Absent on every other order and card. Safe to run again.
alter table orders add column if not exists callout jsonb;
alter table orders add column if not exists tech_history jsonb;
alter table job_cards add column if not exists callout_record jsonb;
