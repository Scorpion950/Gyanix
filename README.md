# Gyanix

Gyanix helps students organize YouTube lectures into collections, resume watching where they left off, and take notes alongside videos. Students can generate AI roadmaps and assessments, practice coding problems, compare progress with friends, and watch lectures together in study rooms.

## Quick start

You need Git, Node.js 24 LTS, pnpm 10.5.2, and a development Supabase project. The commands below use PowerShell. On Windows, `pnpm.cmd` works even when the execution policy blocks the PowerShell shim.

```powershell
git clone https://github.com/Scorpion950/Gyanix.git
Set-Location Gyanix
pnpm.cmd install --frozen-lockfile
Copy-Item apps/web/.env.example apps/web/.env
Copy-Item apps/api/.env.example apps/api/.env
```

1. Set the same Supabase project URL and public key in [the web environment file](apps/web/.env.example) and [the API environment file](apps/api/.env.example). Set the Supabase secret or service-role key in `apps/api/.env`. Leave optional credentials blank until you configure their providers.
2. In a new Supabase project, run [the full schema](supabase/full_schema.sql) once in SQL Editor. For an existing Gyanix project, use [the schema check](supabase/checks/workspace_schema.sql) to identify pending [migrations](supabase/migrations) and apply only those files in order. [Supabase recovery guide](docs/SUPABASE_RECOVERY.md)
3. In Supabase Auth, set the Site URL and add the frontend's `/auth/callback` and `/reset-password` URLs to the redirect allowlist. For Google or GitHub sign-in, enable that provider in Supabase and use the callback URL Supabase supplies in the provider's OAuth settings.
4. Build the shared package, then start both apps.

```powershell
pnpm.cmd --filter @gyanix/shared build
pnpm.cmd dev
```

Open [Gyanix](http://localhost:5173). Vite proxies `/api` to Express on port 3001. In a second terminal, run `Invoke-RestMethod http://localhost:5173/api/ready`. A working application schema returns `success: true` and `data.status: ready`. Check `/api/health` if you need to confirm the HTTP server is running independently of the database.

## Commands

| PowerShell command                               | What it does                                                   |
| ------------------------------------------------ | -------------------------------------------------------------- |
| `pnpm.cmd dev`                                   | Start Vite and Express together                                |
| `pnpm.cmd --filter @gyanix/web dev`              | Start Vite only                                                |
| `pnpm.cmd --filter @gyanix/api dev`              | Start Express only                                             |
| `pnpm.cmd lint`                                  | Lint the workspaces                                            |
| `pnpm.cmd typecheck`                             | Build shared types and check both apps                         |
| `pnpm.cmd test`                                  | Run Vitest. Build the shared package first on a fresh checkout |
| `pnpm.cmd build`                                 | Build shared, API, and web in dependency order                 |
| `pnpm.cmd --filter @gyanix/api start`            | Run the built Express API                                      |
| `node scripts/build-supabase-schema.mjs --check` | Check that the SQL Editor initializer matches the migrations   |

The [SQL regression suite](supabase/tests/workspace_integrity.sql) needs a disposable database with the Gyanix migrations and Supabase Auth schema installed. With `psql` installed and a test connection string in `$env:DATABASE_URL`, run `psql $env:DATABASE_URL -X -v ON_ERROR_STOP=1 -f supabase/tests/workspace_integrity.sql`. The suite rolls back its changes.

## Architecture

| Folder                             | Role                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [apps/web](apps/web)               | React and Vite frontend. Supabase handles browser sessions and Realtime                                |
| [apps/api](apps/api)               | Express HTTP API. It verifies sessions, uses user-scoped Supabase clients for RLS, and calls providers |
| [packages/shared](packages/shared) | TypeScript types, Zod schemas, and shared utilities                                                    |
| [supabase](supabase)               | Ordered migrations, SQL Editor initializer, schema checks, and regression tests                        |
| [scripts](scripts)                 | Environment setup and schema generation                                                                |

## Optional providers

- **YouTube**. Single-video imports can use public oEmbed metadata without a Data API key. Playback works for accessible videos that allow embedding. Full playlist imports, search, and roadmap video recommendations need a working YouTube Data API v3 connection. An administrator can connect a restricted key under **Settings → Integrations → YouTube**. Generate a stable 32-byte hex `ENCRYPTION_KEY` on the API, for example with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. The optional server-side `YOUTUBE_API_KEY` is a legacy fallback. [YouTube Data API setup](https://developers.google.com/youtube/v3/getting-started)
- **Gemini**. Set `GEMINI_API_KEY` and a model your project can use in `GEMINI_MODEL`. The API calls Gemini for new roadmaps, the assistant, generated assessments, and written grading.
- **Judge0**. Host a compatible Judge0 CE service separately with synchronous submissions enabled. Disable network access for submitted programs and enforce CPU, wall time, memory, process, file, and output limits on the runner. Set its HTTPS base URL in `JUDGE0_URL` and `JUDGE0_TOKEN` if the service requires it. Without Judge0, users can edit code, save playground snippets, and run built-in exercises that supply browser-based JavaScript tests. Java, Python, C++, and other server-side execution need the runner.

## Vercel handoff

Create two Vercel projects from this repository. Use Node.js **24.x** on both and enable **Include source files outside of the Root Directory** so the builds can use the workspace lockfile and shared package. The root `packageManager` pins pnpm 10.5.2. Enable Corepack through `ENABLE_EXPERIMENTAL_COREPACK=1` on both projects so Vercel uses that pin. [Vercel monorepos](https://vercel.com/docs/monorepos) · [Vercel package managers](https://vercel.com/docs/package-managers)

| Project | Root       | Framework                  | Output                                                                                                                          |
| ------- | ---------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Web     | `apps/web` | Vite                       | `dist`                                                                                                                          |
| API     | `apps/api` | Express with Fluid compute | Express function using [`src/app.ts`](apps/api/src/app.ts). The local listener lives in [`src/index.ts`](apps/api/src/index.ts) |

Both project configs run `pnpm install --frozen-lockfile`. The [web build](apps/web/vercel.json) runs `pnpm --filter @gyanix/shared build && pnpm --filter @gyanix/web build`. The [API build](apps/api/vercel.json) runs `pnpm --filter @gyanix/shared build && pnpm --filter @gyanix/api build`. The web project serves the SPA for nested routes. The browser sends `/api` requests to the API project's origin.

| Project and scope         | Variables                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Web, browser-public       | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL` (for example, `https://api.example.com/api`)                       |
| API, server-only          | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NODE_ENV=production`, `APP_URL`, `API_URL`, `ALLOWED_ORIGINS` |
| API, optional server-only | `GEMINI_API_KEY`, `GEMINI_MODEL`, `ENCRYPTION_KEY`, `YOUTUBE_API_KEY`, `JUDGE0_URL`, `JUDGE0_TOKEN`                              |
| Both projects, build-time | `ENABLE_EXPERIMENTAL_COREPACK=1`                                                                                                 |

Set the web and API values in both **Preview** and **Production**, using separate Supabase projects and credentials. Use a stable preview frontend origin in `ALLOWED_ORIGINS` and the Supabase redirect allowlist. `ALLOWED_ORIGINS` accepts comma-separated HTTPS origins. Set `APP_URL` and `API_URL` to the corresponding frontend and API HTTPS origins. The browser must be able to reach the preview API origin.

1. Apply pending migrations before testing `/api/ready`. The readiness check includes the service-role-only YouTube table from [migration 026](supabase/migrations/026_youtube_integration.sql).
2. Add the Preview and Production auth callback and reset URLs in Supabase. Enable Realtime and check that `supabase_realtime` includes `notifications`, `messages`, `study_rooms`, `room_participants`, `room_messages`, and `room_invitations`.
3. Keep Fluid compute enabled on the API project. Playlist pagination can use up to 45 seconds for YouTube requests alone. Gemini calls use an 8.5-second SDK timeout per attempt, and Judge0 calls allow 10 seconds per execution. Allow headroom for multiple calls and database work within the same request. Supabase hosts Realtime connections, and Judge0 runs outside Vercel. [Express on Vercel](https://vercel.com/docs/frameworks/backend/express) · [Function duration](https://vercel.com/docs/functions/configuring-functions/duration)
4. Verify the preview API's `/api/health` and `/api/ready`, browser CORS requests, direct refreshes on nested routes, OAuth and recovery returns, Realtime delivery, and the providers you enable.

## Contributing

Run lint, type checks, tests, and builds before opening a pull request. When adding a migration, regenerate `supabase/full_schema.sql` with `node scripts/build-supabase-schema.mjs` and update the related database checks. Keep private environment files and provider secrets in local or hosting configuration.
