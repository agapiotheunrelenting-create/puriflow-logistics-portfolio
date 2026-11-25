-- v134: THE NOTE EMAILED BY ITSELF (the owner, 15 October: "configure the automatic
-- email options in Puriflow Ops and the drivers app"). Puriflow Ops says with every
-- order whether its signed note (a technician's job card, once closed) goes to the
-- customer's email on file by itself: Settings → Email there. Off unless the office
-- switches it on; the driver's Email button works as before either way.
alter table orders add column if not exists email_note boolean not null default false;
