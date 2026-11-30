# Integration hand-off

## Backend
- Project: repository root (`src/app/api/`) plus separate worker (`worker/`).
- Web/API run: `npm run dev` (Next.js); production: `npm run build && npm start`.
- Web local port: `3000`; liveness probe: `GET /api/health` (process-only, not a dependency health check).
- Worker run: `npm run worker`; one-shot smoke run: `npm run worker:once`.
- Worker port/HTTP health endpoint: none; it is a queue poller. Verify via worker logs and `research_jobs` rows.
- Build/install: `npm ci`; Node.js >=22.13.
- Worker env: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (worker only), `GEMINI_API_KEY`, optional `GEMINI_MODEL`, `AI_REQUEST_INTERVAL_MS`, `AI_MAX_RETRIES`, `CROSSREF_MAILTO`, `WORKER_POLL_INTERVAL_MS`, `WORKER_BATCH_SIZE`, `API_ANYTHING_HOME`.

## Frontend
- Project folder: repository root (`.`).
- Commands: `npm run dev`, `npm run build`.
- Live-data seam: direct authenticated Supabase SSR queries in `src/app/page.tsx`, `src/app/sources/page.tsx`, `src/app/activity/page.tsx`; mutations use `src/app/api/**`.
- Mock client/data files to delete: none. This scaffold has no mock datasets or preview-state switcher.
- Web env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Never add the service-role key to Vercel/client variables.

## Routes to smoke-test (authenticated; RLS workspace membership applies)
- `GET /api/health` (public liveness)
- `PATCH /api/leads/{id}/status`
- `POST /api/leads/{id}/notes`
- `PATCH /api/leads/{id}/outreach`
- `GET /api/export?workspace={uuid}&q=&status=&category=`
- `POST /api/sources`
- `PATCH /api/sources/{id}`
- `POST /api/schedules`
- `PATCH /api/schedules/{id}`
- `POST /api/jobs`

## Database / shared types
- PostgreSQL/Supabase; migration tool: Supabase CLI; directory: `supabase/migrations/`.
- Database env: web uses `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY`; worker uses `SUPABASE_URL` + worker-only `SUPABASE_SERVICE_ROLE_KEY`.
- pgTAP checks: `supabase/tests/security.test.sql`.
- No demo, lead, user, or test-fixture seed data. The migration inserts only the two required tenant records and their eleven canonical workspace taxonomies.
- Shared types: no cross-runtime shared package. Web domain/CSV types live in `src/lib/lead-domain.ts`; worker JavaScript is independently validated.

## Services
- Essential: Next.js web/API, Supabase Auth/PostgreSQL/RLS, separate Node.js worker, API Anything read-only site operations, official NIH RePORTER/Europe PMC/ClinicalTrials.gov/Crossref APIs, and Gemini classification/draft suggestions.
- Enhancement: none.

## Remaining integration validation
- Apply migrations and pgTAP locally with `npx supabase db reset && npx supabase test db`.
- Live endpoint/worker smoke tests require user-provided Supabase, API Anything site-operation (when selected), and Gemini credentials; do not provision or deploy cloud services as part of this hand-off.
- No migration or source may add sample leads, outreach sending, arbitrary URL fetching, API Anything browser-tier calls, or writes.
