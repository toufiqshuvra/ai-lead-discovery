# Signal Desk — InNeed Cloud + Translara

GitHub-ready lead research app built with Next.js, TypeScript, Tailwind, Supabase PostgreSQL/Auth, and a separately hosted Node.js 22.13+ worker.

## What it does

- Keeps InNeed Cloud and Translara in separate workspaces, with workspace-scoped categories, sources, leads, notes, schedules, jobs, and activity.
- Uses Supabase Auth and row-level security. Signed-in users can create a workspace and become its first administrator; access to existing workspaces is still granted by that workspace's admins.
- Lets workspace administrators rename or safely archive their workspace, manage member roles, configure category keywords, and set workspace-specific AI classification criteria. Archiving retains records while disabling member access and research.
- Lets analysts configure installed API Anything reads or official NIH RePORTER, Europe PMC, ClinicalTrials.gov, Crossref, and Grants.gov searches, run one-off research, schedule recurring jobs, and review outcomes.
- Accepts natural-language research topics on the dashboard, uses OpenAI to select schema-validated public read operations, and combines them with official research APIs.
- Uses only the documented API Anything Node interface: `listSites()`, `loadSite()`, `describeOperation()`, and `call(site, operation, args, { maxTier: 1, callOnly: true })`. Candidate operations are discovered from the worker's installed catalog and validated against their actual JSON schemas before execution.
- Uses OpenAI server-side to plan searches, screen, classify, and summarize results, and draft editable outreach. Requests are serialized at a minimum six-second interval with temporary-error retries; outreach is never sent automatically.
- Normalizes available researchers, university/institution affiliations, grant/funding details, publication metadata, and source URLs. Transaction-scoped deduplication preserves existing statuses, notes, and edited outreach drafts.
- Supports workspace-scoped search/filtering, status changes, private notes, activity history, and formula-safe, deduplicated CSV exports.

## Local development

1. Use Node.js **22.13 or newer**. Copy `.env.example` to `.env.local` and set the two public Supabase values.
2. Apply reviewed migrations locally and provision trusted users with access to the existing InNeed Cloud and Translara workspaces (see [Deployment](docs/DEPLOYMENT.md)). A user can create a separate workspace after signing in.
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

Database security assertions are in `supabase/tests/`; run them after applying migrations with `npx supabase test db`. The test guide includes workspace administration and two-user/two-workspace RLS verification.

## Project map

- `src/app/` — authenticated dashboard, login, workspace settings and management APIs, source/schedule configuration, activity, and export.
- `src/lib/` — Supabase SSR clients, lead CSV/domain functions, and input validation.
- `supabase/migrations/` — schema, seed taxonomies, RLS, audit triggers, and worker claim RPCs.
- `worker/` — independent polling worker, dynamic API Anything catalog, official public API adapters, OpenAI planner/classifier, and tests.
- `docs/` — security/architecture, testing, and Vercel/Supabase/worker setup.

For a full product and implementation overview, including database tables, frontend surfaces, backend APIs, AI workflows, and the worker lifecycle, see [the technical overview](docs/TECHNICAL_OVERVIEW.md).

No Supabase project, Vercel site, API Anything provider, or worker host is provisioned by this repository.
# ai-lead-discovery
