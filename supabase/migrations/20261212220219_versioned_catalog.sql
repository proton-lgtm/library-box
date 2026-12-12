begin;

-- Keep the complete pre-migration rows privately so dropped fields and legacy
-- link metadata remain recoverable, including values that cannot be mapped.
create schema if not exists catalog_migration_backup;
revoke all on schema catalog_migration_backup from public, anon, authenticated;
create table catalog_migration_backup.games_20261212 as select * from public.games;
create table catalog_migration_backup.game_details_20261212 as select * from public.game_details;
revoke all on all tables in schema catalog_migration_backup from public, anon, authenticated;

create table public.tags (
  tag_id bigint primary key,
  tag_label text not null check (btrim(tag_label) <> '')
);

alter table public.tags enable row level security;
create policy "Authenticated tags read" on public.tags for select to authenticated using (true);
revoke all on public.tags from anon, authenticated;
grant select on public.tags to authenticated;

alter table public.games
  add column thread_id text,
  add column versions text[] not null default '{}';

-- Unknown is an explicit legacy sentinel, not a guessed release number.
alter table public.games disable trigger games_set_updated_at;
update public.games g
set versions = array[coalesce(nullif(d.version, ''), 'Unknown')]
from public.game_details d
where d.game_id = g.id;
alter table public.games enable trigger games_set_updated_at;

alter table public.game_details disable trigger game_details_set_updated_at;
update public.game_details set version = coalesce(nullif(version, ''), 'Unknown');

-- Legacy links were flat host -> URL entries. Their platform and extension were
-- not recorded per link: use the requested combined win/linux bucket and an
-- empty extension, and retain the exact original row in the private backup.
update public.game_details d
set download_links = case when d.download_links = '{}'::jsonb then '{}'::jsonb else
  jsonb_build_object('win/linux', coalesce((
    select jsonb_agg(jsonb_build_object(
      'file_ext', '',
      'provider_slug', e.key,
      'provider_name', e.key,
      'download_url', e.value #>> '{}'
    ) order by e.key)
    from jsonb_each(d.download_links) e
    where jsonb_typeof(e.value) = 'string'
  ), '[]'::jsonb)) end;
alter table public.game_details enable trigger game_details_set_updated_at;

create function public.valid_game_download_links(links jsonb)
returns boolean
language plpgsql
immutable
as $$
declare
  os_key text;
  artifacts jsonb;
  artifact jsonb;
begin
  if jsonb_typeof(links) is distinct from 'object' then return false; end if;
  for os_key, artifacts in select key, value from jsonb_each(links) loop
    if os_key not in ('win', 'mac', 'linux', 'win/linux', 'win-compressed', 'mac-compressed', 'linux-compressed', 'win/linux-compressed')
       or jsonb_typeof(artifacts) is distinct from 'array' then return false; end if;
    for artifact in select value from jsonb_array_elements(artifacts) loop
      if jsonb_typeof(artifact) is distinct from 'object'
         or jsonb_typeof(artifact->'file_ext') is distinct from 'string'
         or jsonb_typeof(artifact->'provider_slug') is distinct from 'string'
         or jsonb_typeof(artifact->'provider_name') is distinct from 'string'
         or jsonb_typeof(artifact->'download_url') is distinct from 'string' then return false; end if;
      if artifact - array['file_ext', 'provider_slug', 'provider_name', 'download_url', 'size_bytes'] <> '{}'::jsonb
         or artifact->>'provider_slug' !~ '[^[:space:]]'
         or artifact->>'provider_name' !~ '[^[:space:]]'
         or artifact->>'download_url' !~* '^https://[^[:space:]/?#]+' then return false; end if;
      if artifact ? 'size_bytes' then
        if jsonb_typeof(artifact->'size_bytes') is distinct from 'number' then return false; end if;
        if (artifact->>'size_bytes')::numeric < 0
           or (artifact->>'size_bytes')::numeric > 9007199254740991
           or trunc((artifact->>'size_bytes')::numeric) <> (artifact->>'size_bytes')::numeric then return false; end if;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

alter table public.game_details
  add constraint game_details_download_links_shape check (public.valid_game_download_links(download_links)),
  drop constraint game_details_pkey,
  alter column version set not null,
  alter column version set default 'Unknown',
  add primary key (game_id, version),
  drop column release_date,
  drop column developer_links,
  drop column operating_systems;

alter table public.games drop column size_bytes;

commit;
