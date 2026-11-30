# Deployment guide

This repository is deployment-ready but does not provision infrastructure. You need a Supabase project, Vercel account, worker host, API Anything installation/configuration, and OpenAI key. Deploy the web and worker as separate services.

## 1. Supabase database and authentication

1. Create a Supabase project and keep its URL, anon/publishable key, and service-role key private as described below.
2. Install/use the Supabase CLI, authenticate, then link and apply migrations:

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```

   The initial migration creates the two workspaces and all eleven requested workspace-scoped taxonomy categories. It creates **no Auth users and no membership rows**.
3. In Supabase Auth settings, configure allowed sign-in methods and disable public signups if not needed. Create/invite trusted users via the Supabase dashboard or a controlled admin flow.
4. Create the initial workspace administrators only after the Auth users exist. In the SQL editor, substitute the actual Auth UUIDs:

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

## 2. Deploy the web app to Vercel

1. Push this repository to GitHub and import it in Vercel as a Next.js project.
2. Set build command `npm run build` and Node.js 22.x.
3. Add only these web environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Deploy, then test login and both workspace access boundaries.

**Never add `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, or worker secrets to Vercel.** The app's server/browser Supabase clients use the anon key and rely on RLS.

## 3. Deploy the worker separately

Use a private worker host/container/platform that supports a continuously running Node.js 22.13+ process and persistent storage for API Anything's installed site configuration. The worker is not a Vercel Function.

1. Configure the worker host environment from `.env.worker.example`:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` — service-role secret, worker only
   - `OPENAI_API_KEY` — server-only AI provider key
   - `OPENAI_MODEL` (optional; default `gpt-4o-mini`)
   - `WORKER_POLL_INTERVAL_MS` (default 15000; minimum 5000)
   - `WORKER_BATCH_SIZE` (default 5; maximum 50)
   - `API_ANYTHING_HOME` on a persistent private volume
   - `API_ANYTHING_LOCAL_ONLY=1` is recommended for a private site catalog
2. Install dependencies from the repository and configure API Anything on the worker host according to the [official API Anything repository](https://github.com/goodnight000/api-anything). Confirm each operation is installed, is read-only, and complies with the source site's terms and limits. Do not enable browser/write modes or place credentials in source arguments.
3. Start the long-running worker with `npm ci --omit=dev && npm run worker`. For a controlled one-off smoke run, start it with `npm run worker:once`.
4. Keep worker stdout/stderr in the platform's protected logs and alert on failed, blocked, rate-limited, or long-running jobs. Do not log keys or full content.
5. Rotate/revoke the service-role key if it is exposed. Never use it in the browser or Vercel.

The worker uses the documented package entry point (`call`, `shutdown`) and `call(site, operation, args, { maxTier: 1 })`. It treats `blocked`, `rate`, and `pending` as explicit terminal job outcomes. It does not call an undocumented API, retry via a browser, or send writes.

## 4. Operations and updates

- Apply later migrations through reviewed pull requests and `supabase db push`.
- Back up the database and test restores before production changes.
- Add a user membership only after verifying the correct Auth UUID, workspace, and role.
- Source operators must review terms and rate limits before enabling a source or schedule.
- Review every AI classification and outreach suggestion. No outreach sending is implemented.
- Rotate Supabase and OpenAI credentials through their providers and redeploy only the worker when worker secrets change.

## Environment file guide

- `.env.example`: public Supabase web settings for local development.
- `.env.worker.example`: template containing worker-only secrets. Do not commit populated copies.
- Vercel: public Supabase URL + anon key only.
- Worker host: service-role key, OpenAI key, Supabase URL, and API Anything persistent configuration.
