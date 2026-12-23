# Deployment guide

This repository is deployment-ready but does not provision infrastructure. You need a Supabase project, Vercel account, worker host, API Anything installation/configuration, and a configured AI provider API key. The NIH RePORTER, Europe PMC, ClinicalTrials.gov, Crossref, and Grants.gov integrations use their official public APIs. Deploy the web and worker as separate services.

## 1. Supabase database and authentication

1. Create a Supabase project and keep its URL, anon/publishable key, and service-role key private as described below.
2. Install/use the Supabase CLI, authenticate, then link and apply migrations:

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

   Initial migrations create example seeded workspaces and their seed taxonomy categories. They create **no Auth users or membership rows**. Later workspace-management migrations preserve these tenants and add secure create/admin, member, taxonomy, criteria, and archival operations for additional workspaces.
3. In Supabase Auth settings, configure allowed sign-in methods and disable public signups if not needed. Create/invite trusted users via the Supabase dashboard or a controlled admin flow.
4. Create the initial administrators for the seeded workspaces only after the Auth users exist. In the SQL editor, substitute the actual Auth UUIDs:

   ```sql
   -- Grant admin to one user for InNeed Cloud:
   insert into public.workspace_members (workspace_id, user_id, role, granted_by)
   select w.id, 'AUTH-USER-UUID'::uuid, 'admin', 'GRANTING-ADMIN-UUID'::uuid
   from public.workspaces w where w.slug = 'inneed-cloud'
   on conflict (workspace_id, user_id) do update set role = excluded.role, granted_by = excluded.granted_by;

   -- Grant separately to Translara only when intended:
   insert into public.workspace_members (workspace_id, user_id, role, granted_by)
   select w.id, 'AUTH-USER-UUID'::uuid, 'analyst', 'GRANTING-ADMIN-UUID'::uuid
   from public.workspaces w where w.slug = 'translara'
   on conflict (workspace_id, user_id) do update set role = excluded.role, granted_by = excluded.granted_by;
   ```

   Memberships are deliberately tenant-specific; do not grant both by default. Keep membership changes in an administrator-controlled process.

5. After signing in, any provisioned user can create a separate workspace from the workspace selector. The database transaction assigns that creator the first `admin` role. Workspace admins can add only existing Auth accounts by email and assign `Admin`, `Analyst`, or `Viewer`; public signup remains disabled unless explicitly enabled by the operator.

For normal web operation, configure Supabase Auth with appropriate site and redirect URLs for the deployed domains. The browser client persists sessions, enables Supabase access-token auto-refresh, and detects URL session callbacks. Supabase refresh locking prevents application callers from issuing independent duplicate refresh sequences. Server routes rely on SSR cookies and may receive a current bearer token from browser API calls. Restart or reauthentication is not expected for ordinary access-token expiration.

The application should show `/login` only for a genuinely missing/invalid session or explicit sign-out, not merely as a result of an access-token expiration. Rotate refresh/recovery settings in Supabase rather than implementing a custom refresh-token store.

## 2. Deploy the web app to Vercel

1. Push this repository to GitHub and import it in Vercel as a Next.js project.
2. Set build command `npm run build` and Node.js 22.x.
3. Add only these web environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Deploy, then test login and both workspace access boundaries.

**Never add `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, or worker secrets to Vercel.** The app's server/browser Supabase clients use the anon key and rely on RLS.

The web UI includes the `single_desk.svg` brand asset and favicon in `public/`, Light/Dark/System presentation, and workspace-aware browser titles. Confirm deployed static assets are included in the Next.js build and configure Supabase redirect URLs for the deployed login/domain routes.

## 3. Deploy the worker separately

Use a private worker host/container/platform that supports a continuously running Node.js 22.13+ process and persistent storage for API Anything's installed site configuration. The worker is not a Vercel Function.

1. Configure the worker host environment from `.env.worker.example`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` — service-role secret, worker only
   - `GROQ_API_KEY` — primary provider key
   - `GEMINI_API_KEY` — optional fallback key
   - `OPENAI_API_KEY` — optional, requires explicit paid-provider opt-in
   - See `.env.worker.example` for model and provider selection.
   - `AI_REQUEST_INTERVAL_MS` (minimum 6000; default 6000)
   - `AI_MAX_RETRIES` (0–10; default 3)
   - `CROSSREF_MAILTO` (optional contact for Crossref's polite pool)
   - `WORKER_POLL_INTERVAL_MS` (default 15000; minimum 5000)
   - `WORKER_BATCH_SIZE` (default 5; maximum 50)
   - `API_ANYTHING_HOME` on a persistent private volume
   - `API_ANYTHING_LOCAL_ONLY=1` is recommended for a private site catalog
2. Install dependencies from the repository and configure API Anything on the worker host according to the [official API Anything repository](https://github.com/goodnight000/api-anything). Confirm each operation is installed, is read-only, and complies with the source site's terms and limits. Do not enable browser/write modes or place credentials in source arguments.
3. Start the long-running worker with `npm ci --omit=dev && npm run worker`. For a controlled one-off smoke run, start it with `npm run worker:once`.
4. Keep worker stdout/stderr in the platform's protected logs and alert on failed, blocked, rate-limited, or long-running jobs. Do not log keys or full content.
5. Rotate/revoke the service-role or OpenAI key if exposed. Never use either in the browser or Vercel.

The worker discovers bundled public operations through API Anything's `listSites()`, `loadSite()`, and `describeOperation()` interfaces. It validates model-produced arguments against installed JSON schemas, then calls `call(site, operation, args, { maxTier: 1, callOnly: true })`; login-cookie sites, writes, and higher-tier operations are excluded. Search jobs can combine those reads with the fixed official public research APIs. A failed provider leaves successful results in place and the job retryable; deduplication protects existing leads on retry. The worker prefers IPv4 when a hostname resolves to both families because some worker/container networks have no IPv6 route. It treats `blocked`, `rate`, and `pending` as explicit outcomes. It does not retry through a browser or send writes.

## 4. Operations and updates

- Apply later migrations through reviewed pull requests and `supabase db push`.
- Back up the database and test restores before production changes.
- Add a user membership only after verifying the correct Auth UUID, workspace, and role.
- Workspace management routes use the user's SSR session and database role checks; do not grant direct browser write access to workspace memberships. Workspace archival is soft and retains records while blocking member access and collection.
- Source operators must review terms and rate limits before enabling a source or schedule.
- Review every AI classification and outreach suggestion. No outreach sending is implemented.
- Source operators must review each provider's terms, fair-use guidance, and rate limits. The worker uses bounded read-only searches and reports provider rate limits without bypassing them.
- Rotate Supabase and OpenAI credentials through their providers and redeploy only the worker when worker secrets change.

## Environment file guide

- `.env.example`: public Supabase web settings for local development.
- `.env.worker.example`: template containing worker-only secrets. Do not commit populated copies.
- Vercel: public Supabase URL + anon key only.
- Worker host: service-role key, OpenAI key, Supabase URL, and API Anything persistent configuration. `CROSSREF_MAILTO` is an optional non-secret contact setting.


### Multi-provider AI configuration

Use `.env.worker.example` as the configuration reference. Groq is primary, Gemini is the optional fallback, and OpenAI requires `AI_ALLOW_PAID_PROVIDERS=true` plus explicit selection. Provider names, models, and keys are independent. Configure model identifiers supported by your account. Never copy keys into documentation or Vercel. Rate limits trigger provider cooldown (honoring Retry-After; one hour when no reset hint is available), while invalid credentials disable the provider until restart. Unclaimed jobs remain queued while all providers are unavailable. An in-flight failed job retains the existing failure/rate-limited status and must be retried through the existing job workflow; automatic database requeue is not introduced. Existing deduplication remains unchanged. Review each enabled provider’s data handling and quota/billing terms before use; the OpenAI opt-in does not enforce billing settings on Groq or Gemini. Run `npm test -- --run` and `npm run worker:once` on the full repository after configuring private credentials.
