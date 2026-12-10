# Gyanix

Gyanix is a study workspace for organizing YouTube lectures, taking notes, generating AI roadmaps and assessments, practicing code, and learning with friends in shared rooms.

## Quick start

You need Git, Node.js 24 LTS, pnpm 10.34.9 (managed via Corepack from `package.json`), and a development Supabase project with Auth enabled. Run these commands in PowerShell. `pnpm.cmd` works when the Windows execution policy blocks the PowerShell shim.

```powershell
git clone https://github.com/Scorpion950/Gyanix.git
Set-Location Gyanix
pnpm.cmd install --frozen-lockfile
Copy-Item apps/web/.env.example apps/web/.env
Copy-Item apps/api/.env.example apps/api/.env
```

1. Enter the same Supabase project URL and publishable or legacy anon key in both application environment files. Set the Supabase secret or service-role key only in `apps/api/.env`.
2. For a fresh project, run [the full schema](supabase/full_schema.sql) once in Supabase SQL Editor. For an existing Gyanix project, use [the schema check](supabase/checks/workspace_schema.sql) and apply pending [numbered migrations](supabase/migrations) in order. See the [recovery guide](docs/SUPABASE_RECOVERY.md) for Data API permissions and schema errors.
3. In Supabase Auth, set the local Site URL to `http://localhost:5173` and allow that origin's `/auth/callback` and `/reset-password` URLs. To enable Google or GitHub sign-in, configure that provider in Supabase and use the callback URL Supabase supplies.

```powershell
pnpm.cmd --filter @gyanix/shared build
pnpm.cmd dev
```

Open [Gyanix](http://localhost:5173). Vite forwards `/api` to Express on port 3001. In a second terminal run `Invoke-RestMethod http://localhost:5173/api/ready`. A ready database returns `success: true` and `data.status: ready`. Use `/api/health` to check that Express is running.

## Environment variables

| Scope                                     | Variables                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Web, public](apps/web/.env.example)      | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL` (`/api`), optional `VITE_APP_URL`.                                                      |
| [API, server-only](apps/api/.env.example) | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NODE_ENV`, `APP_URL`, `API_URL`, `ALLOWED_ORIGINS`. Local `PORT` defaults to 3001. |
| API, optional provider settings           | `ENCRYPTION_KEY`, `YOUTUBE_API_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `JUDGE0_URL`, `JUDGE0_TOKEN`.                                                  |

### YouTube

Sign in as an administrator and open **Profile & Settings** from the top-bar avatar, then **Integrations → YouTube**. Enter the restricted key in **YouTube API key** and choose **Validate and connect**. Use **Replace key** if a connection already exists. The API validates a replacement before storing it. [YouTube Data API setup](https://developers.google.com/youtube/v3/getting-started)

The API checks for an `admin` row in `public.roles` for the signed-in user's Supabase Auth UUID. For a first administrator, the project owner can put the intended existing user's Auth UUID in [`supabase/seed.sql`](supabase/seed.sql) and run the edited SQL after applying the migrations.

Managed credentials require a stable 32-byte hex `ENCRYPTION_KEY` on the API server. Generate one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep it in server configuration. `YOUTUBE_API_KEY` is the legacy server-side fallback.

Playlist imports, YouTube video search, and roadmap lecture recommendations require a Data API key. Individual video imports can use public oEmbed metadata, and accessible videos that allow embedding can play without a key.

### Gemini and Judge0

- Set `GEMINI_API_KEY` and a supported `GEMINI_MODEL` to enable roadmap and assessment generation, the assistant, and written grading.
- Enable **Code Playground** in Profile to use it. Set `JUDGE0_URL` and, if required, `JUDGE0_TOKEN` for server-side execution. Run compatible Judge0 CE on a separate service with synchronous submissions enabled, execution networking disabled, and resource limits. Users can edit code, save snippets, and run built-in browser-based JavaScript exercises without Judge0.

## Commands and layout

| PowerShell command                               | Purpose                                                  |
| ------------------------------------------------ | -------------------------------------------------------- |
| `pnpm.cmd dev`                                   | Start both applications                                  |
| `pnpm.cmd --filter @gyanix/web dev`              | Start Vite                                               |
| `pnpm.cmd --filter @gyanix/api dev`              | Start Express                                            |
| `pnpm.cmd lint`                                  | Lint the workspaces                                      |
| `pnpm.cmd typecheck`                             | Build shared types and check both apps                   |
| `pnpm.cmd test`                                  | Run Vitest after building the shared package             |
| `pnpm.cmd build`                                 | Build shared, API, and web in order                      |
| `pnpm.cmd --filter @gyanix/api start`            | Run the compiled Express API                             |
| `node scripts/build-supabase-schema.mjs --check` | Verify the SQL Editor initializer matches the migrations |

- [apps/web](apps/web) serves the React and Vite workspace. The browser uses Supabase Auth and Realtime.
- [apps/api](apps/api) handles Express routes, session verification, user-scoped database access, and provider calls.
- [packages/shared](packages/shared) contains TypeScript types, Zod schemas, and shared utilities.
- [supabase](supabase) contains migrations, the initializer, and database checks. [scripts](scripts) handles environment and schema generation.

Run `psql $env:DATABASE_URL -X -v ON_ERROR_STOP=1 -f supabase/tests/workspace_integrity.sql` against a disposable database with the Gyanix schema and Supabase Auth installed. The [suite](supabase/tests/workspace_integrity.sql) rolls back its changes.

## Architecture

Gyanix is a pnpm workspace monorepo separated into three packages (`apps/web`, `apps/api`, `packages/shared`) backed by Supabase Postgres, Auth, Storage, and Realtime:

- Browser requests go to the Vite React SPA (`apps/web`), which calls `/api/*` relative paths routed to Express (`apps/api`) while subscribing directly to Supabase Auth and Realtime.
- Express verifies the caller's Supabase JWT on protected endpoints, delegates validation to shared Zod schemas in `packages/shared`, and queries Postgres using user-scoped RLS clients (`createUserClient`) with service-role escalation strictly gated on server checks.
- See [Architecture overview](docs/ARCHITECTURE.md), [Database docs](docs/DATABASE.md), and [Key architectural decisions (ADRs)](docs/DECISIONS.md) for trade-offs and constraints.

## Vercel deployment (multi-service)

Deploy Gyanix as a single Vercel project from the repository root (`./`) using [Vercel Services](https://vercel.com/docs/services) configured in [`vercel.json`](vercel.json). Set Node.js **24.x** and `ENABLE_EXPERIMENTAL_COREPACK=1` so Vercel uses the pinned `pnpm@10.34.9` workspace.

| Service | Root       | Framework | Routing  | Build command                                                                                                  | Output / Entry |
| ------- | ---------- | --------- | -------- | -------------------------------------------------------------------------------------------------------------- | -------------- |
| `web`   | `apps/web` | `vite`    | `/*`     | `pnpm --filter @gyanix/shared build && pnpm --filter @gyanix/web build`                                        | `dist`         |
| `api`   | `apps/api` | `express` | `/api/*` | `pnpm --filter @gyanix/shared build && pnpm --filter @gyanix/api clean && pnpm --filter @gyanix/api typecheck` | `src/app.ts`   |

Both services run under one public HTTPS domain, so browser requests use relative `/api/...` paths and no Vercel `bindings` are required.

1. **Project environment variables (Preview & Production):**
   - **Frontend (`VITE_*`, public):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL=/api`.
   - **Backend (server-only, never `VITE_*`):** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NODE_ENV=production`, `APP_URL`, `API_URL`, `ALLOWED_ORIGINS` (use your single Vercel HTTPS origin; when omitted on Vercel, `env.ts` falls back to Vercel's HTTPS deployment origin).
   - **Optional integrations (backend):** `ENCRYPTION_KEY` (32-byte hex for Admin-managed YouTube credentials in Settings → Integrations), `GEMINI_API_KEY`, `GEMINI_MODEL`, `YOUTUBE_API_KEY` (legacy fallback), `JUDGE0_URL`, `JUDGE0_TOKEN`.
2. **Supabase configuration after deployment:**
   - Apply pending migrations in [supabase/migrations](supabase/migrations) (through [migration 030](supabase/migrations/030_profile_overview_fix.sql)) before expecting `/api/ready` to pass schema checks. Verify with `node scripts/check-migration-compatibility.mjs` locally or [`supabase/checks/workspace_schema.sql`](supabase/checks/workspace_schema.sql) in the SQL Editor.
   - Set **Authentication → URL Configuration → Site URL** to your production HTTPS origin and add both production and `http://localhost:5173` `/auth/callback` and `/reset-password` entries under **Redirect URLs** (keep Google/GitHub provider callbacks pointing to Supabase's `/auth/v1/callback`).
   - Ensure Realtime is enabled for `notifications`, `messages`, `conversation_participants`, `study_rooms`, `room_participants`, `room_messages`, and `room_invitations`.
3. **Runtime limits & optional services:**
   - [`vercel.json`](vercel.json) enables Fluid Compute (`"fluid": true`) and `maxDuration: 60` for `api` (`src/app.ts`) to cover YouTube playlist pagination (up to 45s), Gemini retries, and Judge0 timeouts cleanly.
   - DSA/Playground code execution is delegated to an external `JUDGE0_URL` sandbox rather than running untrusted code inside Vercel Functions.
   - Verify `/api/health`, `/api/ready`, nested SPA route refreshes (`/dashboard`, `/rooms/:id`), auth redirects, and enabled integrations on Preview before promoting to Production.

## Contributing & Agent Skills

Run lint, type checks, tests, schema verification, and builds before opening a pull request:

```powershell
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd test
pnpm.cmd build
node scripts/build-supabase-schema.mjs --check
```

After adding a database migration in `supabase/migrations/`, regenerate `supabase/full_schema.sql` with `node scripts/build-supabase-schema.mjs` and update the related checks.

Project-level agent instructions live in [`AGENTS.md`](AGENTS.md) and follow [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills/tree/main) for structured workflows, verification gates, documentation, and review:

```powershell
# Install globally across supported AI coding tools (Claude Code, Codex, Cursor, etc.)
npx skills add addyosmani/agent-skills

# Or install as an Antigravity CLI plugin
agy plugin install https://github.com/addyosmani/agent-skills.git

# Or keep an optional ignored local checkout under .local-skills/
New-Item -ItemType Directory -Force .local-skills | Out-Null
git clone --depth 1 https://github.com/addyosmani/agent-skills .local-skills/agent-skills
```
