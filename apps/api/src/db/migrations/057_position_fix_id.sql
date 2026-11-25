-- V10.1 A1 (the owner, 23 November 2026: "proper GPS … currently the app only tracks once it's open"): a position the
-- phone took with no signal is kept on the phone and sent when the signal is back, with the time it was taken
-- (recorded_at) and the phone's own id for that fix (fix_id), so a fix sent twice (a retry, a re-send after a dropped
-- answer) is written once. Older rows have no fix_id and are untouched. Safe to run again.
alter table driver_positions add column if not exists fix_id text;
create unique index if not exists driver_positions_fix on driver_positions (driver_id, fix_id) where fix_id is not null;
