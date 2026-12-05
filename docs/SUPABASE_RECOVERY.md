# Restore Gyanix's Supabase Data API access

A working Supabase sign-in verifies Auth. Gyanix workspace requests also need PostgREST to see the application tables. `PGRST205` means PostgREST could not find a table in its schema cache. Supabase projects that disable automatic exposure require explicit PostgreSQL grants even when the tables exist. Row Level Security still applies to authenticated requests. [Supabase Data API change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)

## Check the hosted schema

1. In the Supabase dashboard, open the project used by both `apps/api/.env` and `apps/web/.env`. In **SQL Editor**, choose **New query**.
2. Open [`supabase/checks/workspace_schema.sql`](../supabase/checks/workspace_schema.sql) locally, copy it to the SQL Editor, and click **Run**. The query is read-only. It lists a table, column, function, or grant that identifies each migration.
3. If migrations `001`–`024` are present, run [`025_data_api_access.sql`](../supabase/migrations/025_data_api_access.sql). It grants the listed roles access, creates missing profiles and settings for existing Auth users, and reloads the PostgREST schema cache. It is safe to rerun.
4. If the check finds missing migrations, run the corresponding files under [`supabase/migrations/`](../supabase/migrations/) in numeric order, then run `025_data_api_access.sql`. For an Auth-only project with every schema marker missing, start at `001_core_foundation.sql`. For each file, start a new SQL Editor query with `SET search_path TO public, extensions;`, paste the file contents beneath it, click **Run**, and wait for success before moving on. If an older migration reports an existing object, stop at that file and check whether the database was partially migrated. The original migrations are written for a single application.
5. If the schema and grants are confirmed and PostgREST still reports a stale cache, run `NOTIFY pgrst, 'reload schema';` in the SQL Editor and retry. Keep **Data API** enabled and `public` in the project's exposed schemas. [Supabase schema cache instructions](https://supabase.com/kb/troubleshooting/refresh-postgrest-schema)

If your project uses a migration pipeline, apply the pending files through that same pipeline to preserve its migration history.

## Confirm locally

1. Run `npm run dev` from the repository root. Vite listens on port 5173 and Express on port 3001.
2. Open `http://localhost:3001/api/health` for API liveness. Open `http://localhost:3001/api/ready` for the database check. A healthy result is HTTP 200 with `"status": "ready"`. A schema issue returns `DATABASE_SCHEMA_MISMATCH`, and a connection outage returns `DATABASE_UNAVAILABLE`. The server log includes the PostgREST or SQLSTATE code.
3. Open `http://localhost:5173`, sign in with your usual account, then verify Overview, Notes, Projects, Communities, and Challenges. Save a temporary test note, reopen it, and delete it from the UI when finished.

Use the configured Supabase project URL in both apps. The browser and API public keys may be publishable keys or legacy anon keys. The API's `SUPABASE_SERVICE_ROLE_KEY` accepts a secret key or legacy service-role key. The API calls Supabase Auth to verify sessions. It does not need a Supabase JWT signing secret or direct PostgreSQL connection string at runtime.
