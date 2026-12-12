# Versioned catalog migration

`20261212220219_versioned_catalog.sql` embeds the initial `scripts/tags.json` snapshot in `public.tags`; authenticated users may read it, while anonymous users cannot. Each `game_details` row is keyed by `(game_id, version)`. `games.versions` lists known releases in newest-first order; writers must keep the list and details rows synchronized. A legacy null or empty version becomes the explicit `Unknown` sentinel in both the details row and `games.versions` until identified. `games.thread_id` is null until known.

`download_links` maps OS keys to arrays of `{file_ext, provider_slug, provider_name, download_url, size_bytes?}`. Extra artifact keys, blank provider names or slugs, non-HTTPS URLs, and sizes outside the safe non-negative integer range are rejected. Legacy flat host/URL links become a `win/linux` array, with empty `file_ext` and the original host used for both provider fields. This bucket is a migration assumption, not evidence of platform compatibility. Legacy game size is not assigned to individual files. The migration keeps complete pre-migration rows in the private `catalog_migration_backup` schema, including removed columns and original link and OS values; do not expose this schema through the API. Review and correct the migrated metadata before distributing downloads.

## Release coordination

The migration is a breaking API change: old clients expect one details object and flat links, while new clients expect details arrays and OS-keyed artifacts. Neither client is fully compatible with the other schema. Coordinate a maintenance window or an explicit compatibility layer and client rollout; publishing either side alone can interrupt catalog refreshes. Do not assume installed clients have upgraded. Take and verify an independent database backup, rehearse the migration and restore on a disposable copy, and verify authenticated catalog reads and the new client before reopening access. The private in-database snapshot is recovery data, not a substitute for an independent backup; restoring the previous schema requires a rehearsed rollback and a compatible client.

Each old game has at most one details row, so the initial version array has one entry or is empty when no details exist. Subsequent writers must supply newest-first ordering; the database does not infer or enforce release chronology. Keep the `Unknown` entry until its real version is established.

## Testing

To regression-test on a **disposable empty database**, run from the repository root with a PostgreSQL owner capable of creating roles:

```powershell
psql -X -v ON_ERROR_STOP=1 -d <disposable_database> -f supabase\tests\versioned_catalog.sql
```

The migration commits its own transaction; the test leaves its fixture schema behind in the disposable database. Never point it at a production database.
