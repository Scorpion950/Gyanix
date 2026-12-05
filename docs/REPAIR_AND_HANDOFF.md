# Gyanix — full UI refresh and repair handoff

## Implemented

- Public marketing route at `/` **always shows the hero** (even with a remembered session). Navigation into the signed-in workspace is explicit via "Dashboard" and protected routes. If a browser is bookmarked at `/login`, navigate to `/` to see the hero.
- Public marketing includes the Gyanix laptop preview, benefit cards, interactive steps, FAQ, CTA and responsive footer; copy speaks about real Gyanix features, without fake adoption metrics.
- Login, signup, password recovery and reset now use a matching pastel editorial design with a laptop preview on desktop and a focused, single-column account experience on mobile.
- The signed-in app uses warm neutral surfaces, soft violet accents, accessible navigation, polished buttons/cards/inputs, responsive header/search/menu, and a redesigned dashboard welcome panel. These shared primitives and shell styles apply to learning paths, notes, AI roadmaps, assessments, code practice, community, rooms, messages, profile and the remaining dashboard routes.
- First-time visitors start in light mode; saved theme preferences still work.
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
- For production, point `VITE_API_URL` to the deployed HTTPS API and configure backend `ALLOWED_ORIGINS` for the frontend URL.
- External Supabase, SMTP, OAuth, YouTube and Gemini integrations depend on live credentials, quotas, schema and provider settings; the automated test suite uses isolated test fixtures, not a live account.
- Current lint check finishes with no errors, but the inherited codebase still emits pre-existing TypeScript/ESLint quality warnings. A true browser-based visual pass at 390/768/1440px remains recommended because the execution environment couldn't share the local preview with its browser.
