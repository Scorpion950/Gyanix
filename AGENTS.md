# Gyanix — Project Agent Context

Gyanix is a pnpm monorepo for organizing YouTube lecture collections, Markdown notes, AI roadmaps and assessments, code practice, and synchronized multi-user study rooms backed by Supabase and Express.

Engineering workflows and verification discipline follow [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills/tree/main) (`using-agent-skills`, incremental slices, test-first fixes, five-axis review, and runtime verification).

## Tech Stack

- **Monorepo / Runtime:** Node.js 24 LTS, `pnpm@10.34.9` (`package.json` `packageManager`)
- **Frontend (`apps/web`):** React 18, Vite 5, TypeScript 5.9, Tailwind CSS, Radix UI (`ActionMenu`, `Modal`, `ConfirmDialog`, `ValuePicker`), TanStack Query v5, Zustand v5, React Hook Form + Zod
- **Backend (`apps/api`):** Express 4, TypeScript 5.9 (ESM), Zod schemas, `@supabase/supabase-js` v2, Google Generative AI SDK, Nodemailer
- **Shared (`packages/shared`):** Shared Zod schemas, API types, YouTube URL helpers, Markdown normalizer
- **Database (`supabase`):** PostgreSQL + Supabase Auth + Storage + Realtime (`migrations/001`–`029`, generated `supabase/full_schema.sql`)
- **Deployment:** Vercel multi-service (`vercel.json`: `web` static SPA on `/*`, `api` Express Serverless Function on `/api/*` with `src/app.ts`)

## Essential Commands

Run from the repository root (`e:\My Projects\Gyanix`):

```powershell
pnpm --filter @gyanix/shared build
pnpm dev                                         # Web (Vite :5173) + API (Express :3001)
node scripts/build-supabase-schema.mjs           # Regenerate supabase/full_schema.sql after adding a migration
node scripts/build-supabase-schema.mjs --check   # CI check verifying full_schema.sql matches migrations
pnpm typecheck                                   # Shared build + tsc --noEmit across workspaces
pnpm lint                                        # ESLint across apps/web and apps/api
pnpm test                                        # Vitest across apps/api and apps/web
pnpm build                                       # Full shared + api + web production build
pnpm format:check                                # Prettier formatting verification
```

## Architecture & Conventions

- **API client:** Frontend requests MUST use `apiRequest` from `apps/web/src/lib/api.ts` (never raw `fetch` with manually interpolated bearer tokens) so 401 token refresh and normalized `ApiError` handling remain consistent.
- **Database & RLS:** Always execute user-initiated queries through `createUserClient(accessToken)` so Postgres RLS policies enforce row access. Restrict `supabaseAdmin` to privileged backend operations (`roles` lookup, storage buckets, server-only YouTube key decryption, `study_rooms` deletion broadcast cleanup) after validating ownership explicitly.
- **UI & Accessibility:**
  - Use `ConfirmDialog` (`apps/web/src/components/ui/ConfirmDialog.tsx`) for destructive actions; never use `window.confirm` or `window.prompt`.
  - Keep `ActionMenu` non-modal (`modal={false}`) so 3-dot menus never lock body scroll or trigger layout stalls, and stop click propagation inside portal menu content when mounted over clickable cards.
  - Keep `Card` default variant free of expensive multi-property/backdrop-blur transitions; only interactive cards animate hover border/elevation.
- **Schema & Migrations:** Never edit already-applied migrations. Add the next sequential `supabase/migrations/NNN_<name>.sql` file and run `node scripts/build-supabase-schema.mjs`.
- **Architecture Decisions:** Record major trade-offs in `docs/DECISIONS.md` rather than duplicating rationale across prose files.

## Boundaries & Gotchas

- Never commit `.env`, `.env.local`, `.vercel/`, or scratch test scripts.
- Build `@gyanix/shared` before running typechecks/tests if schemas changed.
- Do not change `"buildCommand"` in `vercel.json` for `api` back to `dist/` emit without verifying Vercel's `@vercel/express` `src/app.ts` TypeScript bundling behavior and `"type": "module"`.
- Verification gate before claiming work complete: `node scripts/build-supabase-schema.mjs --check`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` (plus headless browser verification for UI/performance edits).

## Using `addyosmani/agent-skills`

Install or refresh skills globally or into your agent tool without tracking upstream files in Git:

```powershell
# Multi-agent CLI (70+ agents)
npx skills add addyosmani/agent-skills

# Or Antigravity CLI native plugin
agy plugin install https://github.com/addyosmani/agent-skills.git

# Or optional local reference clone (gitignored under .local-skills/)
git clone --depth 1 https://github.com/addyosmani/agent-skills .local-skills/agent-skills
```

Recommended skills for this established codebase:

- **Context & Design:** `context-engineering`, `api-and-interface-design`, `frontend-ui-engineering`, `documentation-and-adrs`
- **Implementation & Verification:** `incremental-implementation`, `test-driven-development`, `debugging-and-error-recovery`, `browser-testing-with-devtools`, `performance-optimization`, `accessibility-engineering`
- **Review & Shipping:** `code-review-and-quality`, `security-and-hardening`, `shipping-and-launch`
