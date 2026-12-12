\set ON_ERROR_STOP on
-- Run only against a disposable, empty PostgreSQL database. The migration
-- commits its own transaction, so the fixture schema remains afterwards.
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
\ir ../migrations/20261105000000_catalog.sql
insert into public.games (id, name, size_bytes, tags, updated_at) values
  ('00000000-0000-0000-0000-000000000001', 'Known', 123, array['existing'], '2020-01-01'),
  ('00000000-0000-0000-0000-000000000002', 'Unknown', 456, '{}', '2020-01-01'),
  ('00000000-0000-0000-0000-000000000003', 'No details', null, '{}', '2020-01-01');
insert into public.game_details (game_id, description, version, release_date, developer_links, operating_systems, download_links, updated_at) values
  ('00000000-0000-0000-0000-000000000001', 'kept', 'v1', '2020-01-02', '{"home":"https://example.com"}', array['Windows'], '{"host":"https://example.com/file"}', '2020-01-01'),
  ('00000000-0000-0000-0000-000000000002', 'unknown', null, null, '{}', '{}', '{"other":"https://example.com/another"}', '2020-01-01');
\ir ../migrations/20261212220219_versioned_catalog.sql

begin;
do $$ begin
  if (select versions from public.games where name = 'Known') <> array['v1'] then raise exception 'known version lost'; end if;
  if (select versions from public.games where name = 'Unknown') <> array['Unknown'] then raise exception 'unknown version sentinel missing'; end if;
  if (select updated_at from public.games where name = 'Known') <> '2020-01-01'::timestamptz then raise exception 'game timestamp changed'; end if;
  if not exists (select from public.game_details where version = 'Unknown' and description = 'unknown') then raise exception 'unknown details lost'; end if;
  if not exists (select from public.game_details where version = 'v1' and updated_at = '2020-01-01'::timestamptz and download_links = '{"win/linux":[{"file_ext":"","provider_slug":"host","provider_name":"host","download_url":"https://example.com/file"}]}'::jsonb) then raise exception 'link transformation incorrect'; end if;
  if not exists (select from catalog_migration_backup.games_20261212 where name = 'Known' and size_bytes = 123 and tags = array['existing']) then raise exception 'game backup incomplete'; end if;
  if not exists (select from catalog_migration_backup.game_details_20261212 where version is null and download_links = '{"other":"https://example.com/another"}'::jsonb) then raise exception 'details backup incomplete'; end if;
  if has_schema_privilege('authenticated', 'catalog_migration_backup', 'USAGE') or has_table_privilege('anon', 'catalog_migration_backup.games_20261212', 'SELECT') then raise exception 'backup exposed'; end if;
  if not has_table_privilege('authenticated', 'public.tags', 'SELECT') or has_table_privilege('anon', 'public.tags', 'SELECT') then raise exception 'tag permissions incorrect'; end if;
  if not exists (select from pg_policies where schemaname = 'public' and tablename = 'tags' and cmd = 'SELECT') then raise exception 'tags RLS policy missing'; end if;
end $$;
insert into public.game_details (game_id, version) values ('00000000-0000-0000-0000-000000000001', 'v2');
do $$ begin
  begin
    insert into public.game_details (game_id, version) values ('00000000-0000-0000-0000-000000000001', 'v1');
    raise exception 'duplicate game/version accepted';
  exception when unique_violation then null; end;
  begin
    update public.game_details set download_links = '{"unknown":[]}' where version = 'v2';
    raise exception 'unknown OS accepted';
  exception when check_violation then null; end;
  begin
    update public.game_details set download_links = '{"win":[{"file_ext":"zip"}]}' where version = 'v2';
    raise exception 'incomplete artifact accepted';
  exception when check_violation then null; end;
  begin
    update public.game_details set download_links = '{"win": {}}' where version = 'v2';
    raise exception 'non-array OS links accepted';
  exception when check_violation then null; end;
end $$;

-- Reject invalid artifacts through the actual table constraint, not only the helper.
do $$
declare
  invalid jsonb;
  base jsonb := '{"file_ext":"","provider_slug":"host","provider_name":"Host","download_url":"https://example.com/file"}'::jsonb;
begin
  for invalid in select value from jsonb_array_elements(jsonb_build_array(
    base || '{"extra":true}'::jsonb,
    base || '{"provider_slug":"  "}'::jsonb,
    base || '{"provider_name":"\t"}'::jsonb,
    base || '{"download_url":"http://example.com/file"}'::jsonb,
    base || '{"download_url":"https:///missing-host"}'::jsonb,
    base || '{"size_bytes":9007199254740992}'::jsonb,
    base || '{"size_bytes":-1}'::jsonb,
    base || '{"size_bytes":1.5}'::jsonb
  )) loop
    begin
      update public.game_details set download_links = jsonb_build_object('win', jsonb_build_array(invalid)) where version = 'v2';
      raise exception 'invalid artifact accepted: %', invalid;
    exception when check_violation then null; end;
  end loop;
  update public.game_details
  set download_links = jsonb_build_object('win', jsonb_build_array(base || '{"size_bytes":9007199254740991}'::jsonb))
  where version = 'v2';
end $$;
rollback;
