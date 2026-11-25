-- V10.1 CO-1 (Stage C S3, spec §J3): the call-out's report as the customer signed it, kept on the job card at the moment
-- it closes — the printed card, the email and what Ops is told read this copy, never one rebuilt later from a template
-- that may have changed. Absent on every other card. Safe to run again.
alter table job_cards add column if not exists callout_report jsonb;
