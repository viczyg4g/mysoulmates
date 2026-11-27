-- ============================================================================
-- Legacy PDF import: profiles recovered from the old Fluentform submissions
--
-- Additive only. `import_key` records which source PDF a profile came from so
-- re-running the importer is a no-op instead of creating duplicates. Existing
-- rows keep a null key and are untouched; Postgres allows many nulls in a
-- unique index.
-- ============================================================================

alter table public.profiles add column if not exists import_key text;

create unique index if not exists profiles_import_key_key
  on public.profiles (import_key);

comment on column public.profiles.import_key is
  'Source PDF path for profiles imported from the legacy Fluentform archive; null for real signups.';
