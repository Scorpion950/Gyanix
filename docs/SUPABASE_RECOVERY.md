# Restore Gyanix's Supabase Data API access

A working Supabase sign-in verifies Auth. Gyanix workspace requests also need PostgREST to see the application tables. `PGRST205` means PostgREST could not find a table in its schema cache. Supabase projects that disable automatic exposure require explicit PostgreSQL grants even when the tables exist. Row Level Security still applies to authenticated requests. [Supabase Data API change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)

## Initialize a project without the Gyanix schema

1. Open the existing Gyanix project in Supabase and go to **SQL Editor → New query**. Use the default `postgres` role.
2. Copy the entire contents of [`supabase/full_schema.sql`](../supabase/full_schema.sql) into the editor and click **Run** once. This file runs migrations `001` through `026` in order inside one transaction. It checks for existing Gyanix objects before making changes, and verifies tables, RLS, Realtime publication, grants, and account backfill before committing.
3. Look for **Gyanix database initialized** and the profile and settings counts. If the editor reports an error, copy the error text for diagnosis. The transaction rolls back on error.
4. Open [`supabase/checks/workspace_schema.sql`](../supabase/checks/workspace_schema.sql) in a new query and run it. All 25 rows should show `present`.
5. Open [the readiness check](http://localhost:3001/api/ready), then sign in at [Gyanix](http://localhost:5173) using your existing account. If the development servers are stopped, run `npm run dev` from the repository root first. Send the readiness result so the hosted endpoint checks can continue.

The initializer uses the existing Auth users to create missing profiles and settings. It leaves the project URL, credentials, OAuth provider settings, other application tables, and existing Auth rows intact. The [Realtime publication](https://supabase.com/docs/guides/realtime/postgres-changes) includes `messages`, `notifications`, `study_rooms`, `room_participants`, `room_messages`, and `room_invitations`. The project’s Realtime service must also be enabled for live events.

Choose one deployment path. Running the full file installs all 25 migrations. Only run the numbered files independently when you choose the individual-migration path. The `seed.sql` file is optional and grants an admin role, so skip it for normal initialization.

## Repair a partially initialized project

1. In the Supabase dashboard, open the project used by both `apps/api/.env` and `apps/web/.env`. In **SQL Editor**, choose **New query**.
2. Open [`supabase/checks/workspace_schema.sql`](../supabase/checks/workspace_schema.sql) locally, copy it to the SQL Editor, and click **Run**. The query is read-only. It lists a table, column, function, or grant that identifies each migration.
3. If migrations `001`–`024` are present, run [`025_data_api_access.sql`](../supabase/migrations/025_data_api_access.sql). It grants the listed roles access, creates missing profiles and settings for existing Auth users, and reloads the PostgREST schema cache. It is safe to rerun.
4. If the check finds missing migrations, run the corresponding files under [`supabase/migrations/`](../supabase/migrations/) in numeric order. `026_youtube_integration.sql` adds the server-only credential table used by the current readiness endpoint. For an Auth-only project with every schema marker missing, follow the initialization instructions above. For each pending file, start a new SQL Editor query with `SET search_path TO public, extensions;`, paste the file contents beneath it, click **Run**, and wait for success before moving on. If an older migration reports an existing object, check whether the database was partially migrated before continuing.
5. If the schema and grants are confirmed and PostgREST still reports a stale cache, run `NOTIFY pgrst, 'reload schema';` in the SQL Editor and retry. Keep **Data API** enabled and `public` in the project's exposed schemas. [Supabase schema cache instructions](https://supabase.com/kb/troubleshooting/refresh-postgrest-schema)

If the initializer reports that Gyanix objects already exist, use the schema check to identify the missing files. Check the existing objects against the migration contents before applying SQL to a partially migrated database.

If you switch to the Supabase CLI after a SQL Editor installation, compare the remote migration history with the verified schema first. Use `supabase migration list --linked`, then mark only the already installed versions as `applied` before running future migrations. [Supabase migration history documentation](https://supabase.com/docs/guides/deployment/database-migrations)

To regenerate the SQL Editor file from the numbered migrations, run `node scripts/build-supabase-schema.mjs`. Add `--check` to verify that the generated file matches the migrations.

## Confirm locally

1. Run `npm run dev` from the repository root. Vite listens on port 5173 and Express on port 3001.
2. Open `http://localhost:3001/api/health` for API liveness. Open `http://localhost:3001/api/ready` for the database check. A healthy result is HTTP 200 with `"status": "ready"`. A schema issue returns `DATABASE_SCHEMA_MISMATCH`, and a connection outage returns `DATABASE_UNAVAILABLE`. The server log includes the PostgREST or SQLSTATE code.
3. Open `http://localhost:5173`, sign in with your usual account, then verify Overview, Notes, Projects, Communities, and Challenges. Save a temporary test note, reopen it, and delete it from the UI when finished.

Use the configured Supabase project URL in both apps. The browser and API public keys may be publishable keys or legacy anon keys. The API's `SUPABASE_SERVICE_ROLE_KEY` accepts a secret key or legacy service-role key. The API calls Supabase Auth to verify sessions. It does not need a Supabase JWT signing secret or direct PostgreSQL connection string at runtime.
