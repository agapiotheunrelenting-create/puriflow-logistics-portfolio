-- V10.1 A1 (the owner, 23 November 2026: "APK file, our own key"): the newest signed Android app, sent here by the
-- build on GitHub (.github/workflows/android.yml) and downloaded by staff from Install the app. The last three kept.
-- Safe to run again.
create table if not exists app_builds (
  id uuid primary key default gen_random_uuid(),
  platform text not null default 'android',
  version_code integer not null,
  version_name text not null,
  sha256 text not null,
  size_bytes integer not null,
  apk bytea not null,
  uploaded_at timestamptz not null default now(),
  unique (platform, version_code)
);
