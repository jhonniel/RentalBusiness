-- Profile avatar choices. Paste into the Supabase SQL editor. Safe to re-run.
--
-- To undo:
--   alter table public.profiles drop column if exists avatar_path;

alter table public.profiles
  add column if not exists avatar_path text;

comment on column public.profiles.avatar_path is
  'Chosen profile avatar key, stored as choice:{id}. Null keeps the default generated avatar. Written only by the server.';
