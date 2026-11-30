# Signal Desk — InNeed Cloud + Translara

GitHub-ready lead research app built with Next.js, TypeScript, Tailwind, Supabase PostgreSQL/Auth, and a separately hosted Node.js 22.13+ worker.

## What it does

- Keeps InNeed Cloud and Translara in separate workspaces, with workspace-scoped categories, sources, leads, notes, schedules, jobs, and activity.
- Uses Supabase Auth and row-level security. New accounts do not gain workspace access automatically.
- Lets analysts configure existing API Anything site/operation reads, run one-off research, schedule recurring jobs, and review outcomes.
- Uses only the documented API Anything Node interface: `import { call, shutdown } from "api-anything"` and `call(site, operation, args, { maxTier: 1 })`.
- Uses a server-side OpenAI adapter to suggest category, relevance (0–100), explanation, and editable outreach copy. Suggestions are never sent automatically.
- Supports workspace-scoped search/filtering, status changes, private notes, activity history, and formula-safe, deduplicated CSV exports.

## Local development

1. Use Node.js **22.13 or newer**. Copy `.env.example` to `.env.local` and set the two public Supabase values.
2. Apply the database migration and provision at least one workspace admin (see [Deployment](docs/DEPLOYMENT.md)).
3. Run:

   ```sh
   npm install
   npm run dev
   ```

4. Sign in at `http://localhost:3000`. Access is granted by an administrator; there is no public sign-up flow.

The worker is a separate process and has its own private environment. See `.env.worker.example` and [worker deployment](docs/DEPLOYMENT.md#deploy-the-worker-separately). **Never put `SUPABASE_SERVICE_ROLE_KEY` on Vercel or in a browser environment.**

## Verification

```sh
npm run typecheck
npm test
npm run lint
npm run build
```

Database security assertions are in `supabase/tests/security.test.sql`; run them after applying migrations with `npx supabase test db`. The test guide includes two-user/two-workspace RLS verification.

## Project map

- `src/app/` — authenticated dashboard, login, APIs, source/schedule configuration, activity, and export.
- `src/lib/` — Supabase SSR clients, lead CSV/domain functions, and input validation.
- `supabase/migrations/` — schema, seed taxonomies, RLS, audit triggers, and worker claim RPCs.
- `worker/` — independent polling worker, API Anything adapter, OpenAI classifier, and mocked tests.
- `docs/` — security/architecture, testing, and Vercel/Supabase/worker setup.

No Supabase project, Vercel site, API Anything provider, or worker host is provisioned by this repository.
# ai-lead-discovery
