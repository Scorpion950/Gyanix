# Gyanix

Gyanix is a learning workspace for organizing YouTube lectures, taking notes, practicing problems, and studying with other people.

- **My Learning** imports videos and public playlists into private or shared collections. Rearrange lectures and sections, combine educators, and resume playback where you left off.
- **Notes** keeps temporary drafts in the open tab while you navigate. Use **Save note** to store a note in your account. Saved notes support Markdown, search, subjects, and links to lectures and roadmaps.
- **AI Roadmaps and Assessments** use Gemini for structured generation. Roadmaps find embeddable recommendations through the YouTube Data API. Assessments offer multiple choice, written, and mixed formats with stored attempts and feedback.
- **DSA Practice** records attempts, solved problems, revision dates, bookmarks, and study time. Enable **Code Playground** in Profile to access the configured execution service and saved snippets.
- **Community and collaboration** include friends, privacy preferences, direct messages, topic communities, posts and discussions, challenges, and project applications.
- **Study Rooms** share a lecture queue, synchronized playback, chat, and a whiteboard. Everyone watches through their own YouTube embed. Hosts control playback by default.
- **Workspace appearance** offers persistent Light, Dark, and System settings. Landing and authentication pages use their fixed public appearance.

## Local development

Use Node.js 24+, pnpm 10+, and a development Supabase project.

```sh
pnpm install --frozen-lockfile
```

Copy `apps/api/.env.example` to `apps/api/.env` and `apps/web/.env.example` to `apps/web/.env`. Start both services with `pnpm dev`. The web app runs on `http://localhost:5173` and Vite proxies `/api` to Express on port 3001. Run `pnpm build` before a production deployment. The built Express server starts with `pnpm --filter @gyanix/api start`.

| Scope | Variables |
| --- | --- |
| Browser | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`, `VITE_APP_URL` |
| API and authentication | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_ORIGINS`, `APP_URL`, `API_URL`, `PORT` |
| Optional integrations | `GEMINI_API_KEY`, `GEMINI_MODEL`, `YOUTUBE_API_KEY`, `JUDGE0_URL`, `JUDGE0_TOKEN` |
| Optional email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` |

Set `VITE_API_URL` to your deployed API URL ending in `/api` when the frontend and API run on separate origins. Add the frontend origin to `ALLOWED_ORIGINS`. Keep the Supabase service role, Gemini, YouTube, execution, and email credentials in API environment variables.

## Supabase and OAuth

For a database error at startup, follow the [Supabase recovery procedure](docs/SUPABASE_RECOVERY.md).

Apply the SQL files under `supabase/migrations/` in numeric order. An existing installation should apply only its pending migrations after reviewing them against staging. The workspace upgrade starts at `012_workspace_integrity.sql`. Migration `025_data_api_access.sql` explicitly grants table access and creates missing application profiles for existing Auth accounts. Use your established migration pipeline or apply the pending files through the Supabase SQL Editor. Keep existing data and migration history.

Check that the `supabase_realtime` publication contains `notifications`, `messages`, `study_rooms`, `room_participants`, `room_messages`, and `room_invitations`. The migrations add these tables when the publication is available. Messages and rooms also refresh from the API if Realtime is disconnected.

In Supabase Authentication, set the Site URL to your frontend. Allow the web application's `/auth/callback` and `/reset-password` URLs for each environment. For Google or GitHub login, enable the providers in Supabase and configure their OAuth applications to use the callback URL supplied by Supabase. Keep OAuth client secrets in Supabase.

## External services

- **YouTube Data API v3** provides playlist imports, search, duration, availability, and recommendations. Enable it for the Google Cloud project and restrict the API key to that API. Basic metadata for individual videos can use YouTube oEmbed when the Data API key is absent. Actual playback requires an accessible, embeddable video.
- **Gemini** uses `GEMINI_API_KEY` and the configured `GEMINI_MODEL`, which defaults to `gemini-3.8-flash`. Choose a model your account supports. Written grading and new generations require a working provider.
- **Code execution** uses a compatible Judge0 CE API with synchronous submissions enabled. Deploy it in an isolated environment with networking disabled for executions and enforce CPU, wall time, memory, process, file, and output limits on the runner itself. Set its HTTPS base URL in `JUDGE0_URL` and its auth token in `JUDGE0_TOKEN` when required. Java, Python, C++, JavaScript, and C use the runner's configured language IDs. Without a runner, the playground still saves snippets. Built-in DSA exercises that include JavaScript tests can run those tests in the browser.

## Architecture and verification

`apps/web` contains the React and Vite workspace. `apps/api` contains Express routes, Supabase clients, and provider adapters. `packages/shared` contains the TypeScript types and Zod schemas used by both applications. Supabase migrations define the authorization, persisted state, and transactional operations.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f supabase/tests/workspace_integrity.sql
```

Run the SQL regression suite against a disposable database with the migrations and Supabase auth schema installed. It uses synthetic identities and rolls back its changes. Provider tests can use fixtures. Before deploying, verify hosted OAuth, YouTube playback and imports, Gemini generation and grading, Judge0, and Supabase Realtime with development accounts.

[MIT License](LICENSE)
