-- Keeping the password one was given (Puriflow Ops v92, the office on
-- 30 September): at the first sign-in a worker may keep the password a
-- manager (or the setup) gave them instead of choosing their own. Kept,
-- it is recorded here, so the Passwords screen can say so — whoever set
-- it still knows it. Cleared when they choose their own, and on a reset.
alter table drivers add column if not exists password_kept_at timestamptz;
