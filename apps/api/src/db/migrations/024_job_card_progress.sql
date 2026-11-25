-- v99 (the office, 1 and 4 October, image 12): a technician's Save progress
-- must save, say so, and let them make changes afterwards. When the notes,
-- the materials or the vehicle were last saved from the job card: the
-- phone opens a card saved before in its saved state ("Progress saved"),
-- with Make changes to edit it again. Null: nothing saved yet.
alter table job_cards add column if not exists progress_saved_at timestamptz;
