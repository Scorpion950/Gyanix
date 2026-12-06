# Gyanix

Gyanix is a study workspace for organizing YouTube lectures, taking notes, generating AI roadmaps and assessments, practicing code, and learning with friends in shared rooms.

## Quick start

You need Git, Node.js 24 LTS, pnpm 10.5.2, and a development Supabase project with Auth enabled. Run these commands in PowerShell. `pnpm.cmd` works when the Windows execution policy blocks the PowerShell shim.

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
| [Web, public](apps/web/.env.example)      | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`. Use `/api` locally.                                                                    |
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

## Vercel handoff

Create two Vercel projects from the repository. Set Node.js **24.x**, enable **Include source files outside of the Root Directory**, and set `ENABLE_EXPERIMENTAL_COREPACK=1` to use the root pnpm pin. Both configurations install with `pnpm install --frozen-lockfile` and build `@gyanix/shared` before the application. [Vercel monorepos](https://vercel.com/docs/monorepos) · [Corepack configuration](https://vercel.com/docs/builds/configure-a-build#corepack)

| Project | Root       | Build and entry                                                                                              |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| Web     | `apps/web` | Vite builds `dist` and serves SPA routes. [Web configuration](apps/web/vercel.json)                          |
| API     | `apps/api` | Express on Fluid compute uses [`src/app.ts`](apps/api/src/app.ts). [API configuration](apps/api/vercel.json) |

1. Set the environment variables above for Preview and Production, using separate Supabase projects and credentials. Set `VITE_API_URL` to the matching HTTPS API URL ending in `/api`, `NODE_ENV` to `production` for the API, and `APP_URL` and `API_URL` to the corresponding HTTPS origins. Add the web origins to the API's comma-separated `ALLOWED_ORIGINS`.
2. Apply pending migrations before checking `/api/ready`. It checks the YouTube credential table from [migration 026](supabase/migrations/026_youtube_integration.sql). [Migration 027](supabase/migrations/027_message_notifications.sql) enables new direct-message notifications.
3. Allow each frontend's auth callback and reset URLs in Supabase. Enable Realtime for `notifications`, `messages`, `study_rooms`, `room_participants`, `room_messages`, and `room_invitations`.
4. Keep sufficient API function duration for provider work. Playlist pagination can take up to 45 seconds, Gemini calls have an 8.5-second SDK timeout per attempt, and Judge0 calls allow 10 seconds each. [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration)
5. On Preview, verify `/api/health`, `/api/ready`, CORS, direct refreshes on nested routes, auth redirects, Realtime, and the providers you enabled.

## Contributing

Run lint, type checks, tests, and builds before opening a pull request. After adding a migration, regenerate the initializer with `node scripts/build-supabase-schema.mjs` and update the related database checks.

Optional design and documentation skills live in the ignored `.local-skills/` directory. To recreate it in a fresh clone, run these commands from the repository root.

```powershell
New-Item -ItemType Directory -Force .local-skills | Out-Null
git clone --depth 1 https://github.com/Leonxlnx/taste-skill .local-skills/taste-skill
git clone --depth 1 https://github.com/basalt3/spojt .local-skills/spojt
git clone --depth 1 https://github.com/2389-research/landing-page-design .local-skills/landing-page-design
git clone --depth 1 https://github.com/addyosmani/agent-skills .local-skills/agent-skills
```

Use Taste Skill and Spojt for responsive and theme references, landing-page-design for hero work, and `.local-skills/agent-skills/skills/documentation-and-adrs/SKILL.md` for README and prose guidance.
