# Gyanix — full UI refresh and repair handoff

## Implemented

- Public marketing route at `/` **always shows the hero** (even with a remembered session). Navigation into the signed-in workspace is explicit via "Dashboard" and protected routes. If a browser is bookmarked at `/login`, navigate to `/` to see the hero.
- Public marketing includes the Gyanix laptop preview, benefit cards, interactive steps, FAQ, CTA and responsive footer; copy speaks about real Gyanix features, without fake adoption metrics.
- Login, signup, password recovery and reset now use a matching pastel editorial design with a laptop preview on desktop and a focused, single-column account experience on mobile.
- The signed-in app uses neutral light and graphite dark surfaces with Gyanix orange. Shared cards, controls, navigation, dialogs, and Markdown styles apply throughout the workspace. Workspace appearance can follow the system or a saved preference. The hero and authentication pages have fixed appearances.
- Roadmaps support independent output and lecture languages, collapsible phases, progress, and owner-only deletion by ID. The YouTube Data API connection is managed by administrators in Settings → Integrations.
- Missing public Supabase configuration no longer crashes the entire marketing website on import. Account forms explain missing configuration; server-side Supabase signup errors offer more actionable diagnostics.
- Password recovery routes: `/forgot-password` and `/reset-password`, powered by the configured Supabase project.
- Registration error handling and correct email-confirmation state, with throttled username availability checks.
- Fail-closed backend authentication: unsigned JWT payloads can no longer be used as valid sessions when Supabase is slow or unavailable. Synthetic tokens are accepted only inside isolated automated tests.
- Password/token-sensitive error logs reduced to generic operation messages; tests cover log redaction.
- YouTube API operations have bounded network waits; playlist imports now return a clear error if external metadata cannot be obtained instead of pretending to import an empty course.
- Route-based lazy loading to reduce initial JavaScript for public visitors.
- Repaired light-theme/autofill styling and removed references to missing web metadata images.

## Local setup

1. Install Node 24+ and pnpm; run `pnpm install --frozen-lockfile`.
2. Copy `apps/web/.env.example` to `apps/web/.env` and `apps/api/.env.example` to `apps/api/.env`.
3. Enter your own Supabase configuration. Keep service-role keys, JWT secrets, YouTube/AI keys, and SMTP passwords in **`apps/api/.env` only**.
4. Apply the project's Supabase migrations and configure any desired email/OAuth redirect URLs.
5. Run `pnpm dev` (frontend localhost:5173; backend localhost:3001).
6. Validate with `pnpm typecheck`, `pnpm test`, `pnpm lint` and `pnpm build`. `pnpm typecheck` first compiles the shared package on a clean checkout.

## Signup troubleshooting

The browser screenshot's signup error cannot be fixed solely in frontend CSS. To enable real accounts, a Supabase project, email/OAuth provider settings, configured database schema, and correct app URLs are necessary.

1. Set the **public** project URL and publishable/anon key in `apps/web/.env` (see `apps/web/.env.example`); restart Vite. Never add a Supabase service-role key here.
2. Set corresponding server-side keys in `apps/api/.env`, run migrations for the chosen project, and verify that the users/profile signup trigger does not error.
3. In Supabase Auth settings, allow signup and configure redirect URLs, SMTP/email confirmation or OAuth providers as needed. If an account request produces an HTTP 500/database error, inspect the matching Supabase Auth logs and any `auth.users` database trigger rather than retrying the same password.
4. Check browser console/network and backend logs for codes/statuses; **never log passwords, authorization headers or secret keys**. Passwords in your own browser's Network *request payload* are a normal consequence of password-based signup, but secrets should not be written into server logs.

## Security and operating notes

- The source archive deliberately excludes real `.env` files, Git history, `node_modules`, build output and local caches. Copy existing settings privately or populate templates; do not put server secrets into Vite's `VITE_` variables.
- If the password visible in the provided screenshot was real, **change it now** and invalidate any reused credentials. A password is inherently visible to the submitter in their own browser DevTools Network payload; it is not the same as logging it to the terminal.
- External Supabase, SMTP, OAuth, YouTube, Gemini, and Judge0 functionality depends on live credentials and provider configuration. Automated API tests use isolated fixtures.

## Vercel deployment handoff

Import the repository into two Vercel projects. Select Node.js 24.x and allow each project to include files outside its Root Directory so it can use the workspace lockfile and `packages/shared`. The root `package.json` pins pnpm 10.5.2.

| Project | Root Directory | Install command | Build command | Output |
| --- | --- | --- | --- | --- |
| Web (Vite) | `apps/web` | `pnpm install --frozen-lockfile` | `pnpm --filter @gyanix/shared build && pnpm --filter @gyanix/web build` | `dist`, with SPA route fallback |
| API (Express) | `apps/api` | `pnpm install --frozen-lockfile` | `pnpm --filter @gyanix/shared build && pnpm --filter @gyanix/api build` | Vercel Express function from `src/app.ts`. Leave Output Directory unset. |

- **Web, public build variables.** Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Supabase publishable/anon key), and `VITE_API_URL=https://<api-domain>/api`. These are embedded in the browser bundle. `VITE_APP_URL` is an optional example value. The OAuth callback uses the current Web origin.
- **API runtime variables.** Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `ALLOWED_ORIGINS=https://<web-domain>`, `APP_URL=https://<web-domain>`, and `API_URL=https://<api-domain>`. Set `NODE_ENV=production` if it is not supplied by the runtime. Include additional Web origins explicitly if authorized for previews.
- **API server-only secrets.** Set `SUPABASE_SERVICE_ROLE_KEY` and a stable `ENCRYPTION_KEY` for managed YouTube credentials. Generate the latter with `openssl rand -hex 32`. Changing it requires replacing the saved YouTube credential. `YOUTUBE_API_KEY` is an optional legacy environment connection for the same authorized project. Connect or replace it through the administrator interface after migration.
- **Optional providers.** Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL` for AI. Set `JUDGE0_URL` and, if required by that service, `JUDGE0_TOKEN` for Code Playground execution. Judge0 must run as a separate isolated service. Judge requests are bounded to 10 seconds, individual Gemini requests to 8.5 seconds, and playlist lookup to 45 seconds. Keep Fluid compute enabled and configure the API project for at least a 120-second function duration to allow time for playlist metadata and database writes. Realtime connects from the browser directly to Supabase.
- **Database.** On an existing database, use `supabase/checks/workspace_schema.sql` to check the migration state, then apply pending files in order, including `026_youtube_integration.sql`. For a project with an empty Gyanix application schema, use `supabase/full_schema.sql` once. Use a server-managed `admin` role for authorized operators. Verify `/api/health` and `/api/ready` on the API domain before enabling traffic.
- **OAuth and recovery.** In Supabase Auth URL Configuration, use `https://<web-domain>` as Site URL. Allow `https://<web-domain>/auth/callback` and `https://<web-domain>/reset-password`. Configure Google and GitHub OAuth apps to use the Supabase callback `https://<project-ref>.supabase.co/auth/v1/callback` or the equivalent callback shown by the existing Supabase custom domain. Preserve the existing provider credentials. Configure Supabase Auth SMTP if needed. `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` are reserved by the API configuration.

After deploying, verify a refreshed nested SPA route, sign-in and recovery, a Realtime update, YouTube single-video and full-playlist imports, roadmap generation and recommendations, and Judge0 execution if enabled. [Vercel monorepos](https://vercel.com/docs/monorepos) · [Express on Vercel](https://vercel.com/docs/frameworks/backend/express) · [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
