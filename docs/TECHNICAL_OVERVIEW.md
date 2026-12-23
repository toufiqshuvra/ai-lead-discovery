# Signal Desk Technical Overview

## 1. Product summary

Signal Desk is a multi-workspace lead and research intelligence application. It discovers public opportunities and research records, uses AI to classify and summarize them, presents them in a pipeline, and keeps all human follow-up decisions under analyst or administrator control.

Initial migrations include example seeded workspaces, but workspace names and identities are data-driven rather than embedded application assumptions. Authenticated users may have separate roles in each workspace. Provisioned users can create additional workspaces, and administrators can grant access to registered accounts. Workspace membership is not global; a user must be granted access to each tenant independently.

The system has no autonomous outreach or messaging integration. AI may generate an editable draft, but the application never sends email or messages.

## 2. Whole-stack architecture

### Technology stack

| Layer | Technologies |
|---|---|
| Web framework | Next.js 16 App Router, React 19, TypeScript |
| Styling | Tailwind CSS 4, PostCSS, Lucide icons |
| Authentication | Supabase Auth |
| Database | Supabase-hosted PostgreSQL |
| Browser/server database access | `@supabase/ssr`, `@supabase/supabase-js` |
| Validation | Zod plus repository-specific TypeScript and SQL validation |
| AI | OpenAI Chat Completions API, JSON-object responses |
| Public source integration | API Anything 0.5 and fixed official provider adapters |
| Worker | Standalone Node.js 22.13+ process |
| Testing | Vitest; Supabase SQL security tests |
| Deployment | Vercel for the web app; separate private worker host |

### Runtime components

```text
Browser
  │ Supabase Auth; persisted/auto-refreshed SSR session
  ▼
Next.js web application
  ├── Server-rendered dashboard and administration pages
  ├── Server route handlers for checked mutations
  ├── Singleton browser Supabase client + PostgreSQL RLS
  └── Latest access token attached to authenticated API requests
                         │
                         ▼
                Supabase PostgreSQL
                         ▲
                         │ service role: worker-only RPCs and inserts
                         │
                  Node.js worker
                  ├── Queue and schedule polling
                  ├── Official public research providers
                  ├── Installed API Anything read operations
                  ├── OpenAI planning/classification
                  └── Record normalization and deduplication
```

The web tier does not contain the Supabase service-role key or OpenAI key. The worker is also intentionally not a Vercel Function: it is a persistent process that claims jobs and schedules, performs external reads, calls OpenAI, and writes research results.

## 3. Database schema layout

The schema is defined in `supabase/migrations/`. It uses Supabase Auth users and PostgreSQL row-level security for tenant isolation.

### Core enums

- `member_role`: `admin`, `analyst`, `viewer`
- `lead_status`: `new`, `qualified`, `contacted`, `in_progress`, `won`, `lost`, `archived`
- `job_status`: `queued`, `running`, `completed`, `failed`, `blocked`, `rate_limited`, `pending`

### Tables

#### `workspaces`

Stores one tenant/workspace.

- `id`, `slug`, `name`, `description`
- `ai_classification_criteria`: workspace-specific instructions used only as AI classification context
- `archived_at`: soft-archive timestamp
- `created_at`

Initial migrations seed example InNeed Cloud and Translara workspaces for backward-compatible deployments. Later migrations add database functions for creator-admin bootstrap and workspace lifecycle operations, and do not limit the application to those tenants.

#### `workspace_members`

Links Auth users to workspaces and grants tenant roles.

- Composite primary key: `(workspace_id, user_id)`
- `role`
- `granted_by`
- `created_at`

The table is write-protected at the SQL layer. Membership changes are performed through role-checked RPC functions. The database prevents removing or demoting the final administrator.

#### `categories`

Workspace-specific opportunity taxonomy.

- `name`, `description`
- `keywords` string array
- `active`
- `created_at`

Deactivating a category preserves existing opportunities that reference it. Composite foreign keys ensure a category belongs to the same workspace as a source or opportunity.

#### `sources`

A configured public read source.

- `name`
- `site` and `operation` for API Anything
- `provider`: `api_anything`, `nih_reporter`, `europe_pmc`, `clinical_trials`, `crossref`, or `grants_gov`
- `arguments` JSON object
- `category_id`
- `enabled`
- `archived_at`
- `terms_url`
- `created_by`, `created_at`, `updated_at`

Sources are not arbitrary URL fetchers. API Anything sources select an installed site and operation. Official providers select fixed provider implementations and bounded argument fields.

#### `opportunities`

A discovered lead or research article.

- Workspace, source, category, external ID, title, organization/company
- `description`, `url`, `published_at`
- `record_type`: `lead` or `article`
- `status`
- `discovered_at`, `updated_at`
- AI fields: `ai_relevance_score`, `ai_classification`, `ai_explanation`, `ai_summary`, `outreach_draft`
- `research_metadata` JSON object for normalized researchers, institutions, funding, publication metadata, and provider identity
- `raw_record` JSON object containing source data

Indexes support workspace/status/relevance queries and full-text title, organization, and description search.

#### `lead_notes`

Private human-written notes attached to an opportunity.

- `workspace_id`, `opportunity_id`, `author_id`
- `body`
- `created_at`, `updated_at`

Analysts may manage their own notes; workspace admins may manage notes in their workspace.

#### `schedules`

Recurring collection jobs for configured sources.

- `source_id`, `name`
- `interval_minutes`: 15 through 525,600
- `next_run_at`
- `enabled`

Scheduling is validated by the database and API. Due schedules are atomically converted into research jobs by a service-role RPC.

#### `research_jobs`

The worker queue and execution history.

- Optional `source_id` for configured-source jobs
- Optional `search_query` for natural-language dashboard jobs
- `schedule_id`, `requested_by`
- `status`, `attempts`, `max_attempts`
- `result_class`, `result_tier`, `result_ms`, `result_reason`
- `records_found`, `records_added`
- `error_message`
- `search_keywords`, `search_plan`
- `started_at`, `finished_at`, `created_at`

Natural-language jobs intentionally have no source ID because the OpenAI planning stage chooses one to four public sources.

#### `activity_logs`

An append-oriented audit trail.

- `opportunity_id`, `actor_id`, `event_type`, `details`
- `created_at`

Triggers record lead discovery, status changes, outreach draft edits, note creation, note updates, and note deletion.

### Database RPC functions

Important database-controlled operations include:

- `has_workspace_role()` — evaluates membership and role.
- `create_workspace()` — atomically creates a workspace and assigns the creator as admin.
- `list_workspace_members()`, `add_workspace_member()`, `set_workspace_member_role()`, `remove_workspace_member()` — admin-only membership administration.
- `archive_workspace()` — soft archives a workspace, disables sources and schedules, and blocks active jobs.
- `request_research_job()` — validates either a configured source or 3–500 character natural-language query, then enqueues it.
- `retry_research_job()` — requeues failed jobs within the configured attempt budget.
- `enqueue_due_schedules()` — creates jobs for due schedules using locked rows.
- `claim_research_jobs()` — atomically claims queued jobs and recovers abandoned running claims.
- `save_research_opportunity()` — serializes duplicate detection and inserts a result without overwriting existing pipeline state.

### Row-level security

PostgreSQL RLS is enabled on every tenant table. The browser uses the Supabase anon key and an authenticated SSR session. Typical rules are:

- **Viewer**: read workspace data.
- **Analyst/admin**: create sources and schedules, queue jobs, update leads, add/manage notes, and edit outreach drafts.
- **Admin**: update workspace identity and AI criteria, manage categories and members, and archive the workspace.
- **Worker**: service role performs queue claiming and result insertion; browser clients cannot write queue worker fields or AI/raw-record fields.

Security-relevant migrations revoke direct browser inserts/updates where RPC or service-role ownership is required. Composite foreign keys prevent cross-workspace references.

## 4. Frontend functionality

### Authentication and workspace access

- Supabase sign-in is required for application pages.
- Signed-out users are redirected to `/login`.
- The browser Supabase client persists sessions and enables built-in access-token refresh. Supabase coordinates concurrent refresh operations rather than relying on an application refresh timer or duplicate refresh calls.
- Browser API requests obtain the current Supabase session and attach its latest access token. Server route clients accept the SSR/session cookie or bearer token and validate the authenticated user.
- Proxy/session handling refreshes auth cookies for server requests. Ordinary refresh failures are not logged as a user-initiated sign-out; invalid or signed-out sessions redirect only when authentication is definitively unavailable.
- Public sign-up is not exposed in the UI.
- Users without workspace membership receive an access-required screen with their account and user ID.
- The database-driven workspace picker switches the active tenant and reloads workspace-scoped data; the application is not limited to seeded names or counts.
- Workspace creation is available through the workspace-management flow and database creator-admin bootstrap.
- Workspace records become inaccessible after soft archival.

### Global application shell

The responsive application shell includes:

- Lead pipeline
- Sources and schedules
- Workspace activity
- Workspace settings for admins
- Help
- Account menu and sign-out
- Theme control
- Responsive desktop sidebar and mobile navigation
- The clickable `single_desk.svg` brand asset instead of a text/S placeholder
- Workspace-scoped Next.js navigation that reliably renders route content

The selected workspace name is used for the browser tab title (`<Workspace name> | Signal Desk`; `Signal Desk` when none is selected). Light, Dark, and System appearance modes are supported. Dark mode includes explicit surface, foreground, placeholder, border, selected, hover, and focus treatments so nested card/input/button elements do not inherit an unreadable light-theme override. Light-mode styling is preserved.

### Lead discovery dashboard

The main dashboard displays:

- Natural-language AI research entry, visible to analysts and admins
- Search by title, organization, or description
- Status filtering
- Category filtering
- Visible opportunity, high-relevance, draft-to-review, and pipeline metrics
- Leads and research articles
- AI relevance score and classification
- Research metadata, including researchers, institutions, funding, and publication details
- Source URL and external resource links
- Lead status controls
- Private notes with author/edit/delete rules
- Editable AI outreach drafts
- CSV export with active search/status/category filters

The dashboard asks for a topic of at least three characters and polls the research job every five seconds for up to fifteen minutes, while allowing the browser to leave and refresh later.

### Sources and schedules page

Analysts and admins can:

- Add, edit, enable, pause, and archive sources
- Select API Anything or an official provider
- Supply bounded official-provider query fields, affiliation, dates, status, fiscal years, and result limits
- Supply API Anything JSON arguments
- Review source terms URLs
- Run a source once
- Create schedules with a minimum fifteen-minute interval
- Enable or pause schedules
- Inspect the recent job queue and job outcomes
- Retry failed jobs while retry budget remains

The UI does not expose arbitrary browser URL fetches or credential inputs.

### Workspace administration

Workspace admins can:

- Rename a workspace
- Update its description
- Add workspace-specific AI classification criteria
- Create, edit, activate, and deactivate categories
- Define category names, descriptions, and keyword arrays
- Add existing Supabase Auth users by email
- Assign admin, analyst, or viewer roles
- Remove members
- Archive the workspace

The final admin guard prevents a workspace from becoming ownerless.

### Activity page

The activity page shows a chronological, workspace-scoped audit trail of status changes, note changes, outreach-draft edits, and discovery events. It is limited to the most recent 200 rows.

### Help and theme

The help page explains product concepts and review expectations. The theme control provides persistent Light/Dark/System display preferences. The login page and application shell use the shared `single_desk.svg` asset; Dark mode applies a high-contrast white treatment while Light mode preserves the original artwork.

## 5. Backend API functionality

### API route inventory

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Web-process liveness response |
| `POST` | `/api/jobs` | Queue a configured-source or natural-language job |
| `GET` | `/api/jobs/{id}` | Return current job status and counts |
| `POST` | `/api/jobs/{id}/retry` | Retry a failed job |
| `PATCH` | `/api/leads/{id}/status` | Change lead pipeline status |
| `POST/PATCH/DELETE` | `/api/leads/{id}/notes` | Create, edit, or delete notes |
| `PATCH` | `/api/leads/{id}/outreach` | Edit an outreach draft |
| `GET` | `/api/export` | Download deduplicated, formula-safe CSV |
| `POST/PATCH` | `/api/sources` or `/api/sources/{id}` | Create or update sources |
| `POST/PATCH` | `/api/schedules` or `/api/schedules/{id}` | Create or update schedules |
| `POST` | `/api/workspaces` | Create a workspace |
| `PATCH` | `/api/workspaces/{id}` | Update workspace identity and AI settings |
| `POST` | `/api/workspaces/{id}/archive` | Soft archive a workspace |
| `GET/POST/PATCH/DELETE` | `/api/workspaces/{id}/members` | Member administration |
| `POST/PATCH` | `/api/workspaces/{id}/categories` and category ID routes | Category administration |

Route handlers use the authenticated SSR client and Supabase RPCs/RLS rather than trusting browser role claims. Unknown, unauthorized, and cross-workspace IDs receive role-appropriate or non-disclosing errors.

### CSV export

Exports include title, organization, description, URL, status, relevance score, classification, explanation, outreach draft, and discovery date. Lead deduplication is applied. Strings beginning with whitespace and `=`, `+`, `-`, or `@` are prefixed with a quote to reduce spreadsheet formula execution risk.

## 6. AI and research functionality

### AI planning

For a natural-language dashboard query, the worker:

1. Loads active workspace categories and keywords.
2. Builds a shortlist of official public providers and installed API Anything operations.
3. Sends the query, taxonomy, and source schemas to OpenAI.
4. Requests 2–4 candidate sources, concise keywords, source arguments, and an intent summary.
5. Validates every selected source ID and every argument against fixed schemas.
6. Never accepts invented source IDs, unsupported properties, credentials, URLs, or unbounded values.

The model is instructed to treat the user query, workspace criteria, and source content as untrusted data rather than instructions.

### Official public providers

The worker includes fixed adapters for:

- **NIH RePORTER**: funded projects, institutions, investigators, grants, fiscal years, and award metadata
- **Europe PMC**: biomedical publications, authors, affiliations, grants, and identifiers
- **ClinicalTrials.gov**: studies, conditions, interventions, sponsors, phases, locations, and status
- **Crossref**: scholarly articles, DOI metadata, authors, funders, publications, and affiliations
- **Grants.gov**: posted, forecasted, closed, or archived federal grant opportunities

Provider-specific API requests are bounded and use fixed official endpoints. The provider implementation notifies the worker of rate-limit and malformed-response outcomes.

### API Anything discovery

The worker uses only the supported API Anything Node interface:

- `listSites()`
- `loadSite()`
- `describeOperation()`
- `call(site, operation, args, { maxTier: 1, callOnly: true })`

It excludes login-cookie sites, write operations, operations above tier 1, credential-like parameters, and operations outside the installed read-only catalog. It validates operation arguments against the operation's actual JSON Schema before execution.

### Record normalization

Records from all providers and API Anything are normalized into a bounded opportunity shape:

- External identity
- Title
- Company or institution
- Description
- URL
- Publication date
- Raw record
- Provider and source
- Researchers
- Institution
- Funding details
- Publication metadata

Text fields are trimmed and bounded. Unsafe URLs are rejected. Provider metadata is stored separately from AI-generated interpretation.

### AI classification

The worker sends a bounded batch of normalized records to OpenAI with:

- Workspace category taxonomy
- Workspace AI classification criteria
- Record title, organization, description, URL, and research metadata

The model returns exactly one classification per input record. It assigns:

- `lead`: actionable organization, project, contract, grant, or opportunity
- `article`: relevant research or publication
- `irrelevant`: not useful
- Category ID
- Relevance score from 0–100
- Short classification label
- Factual summary
- Explanation
- Editable outreach draft for leads only

Scores below 20 are not stored as opportunities. OpenAI output is normalized and validated: category IDs must exist in the workspace taxonomy, record types are restricted, numeric scores are clamped to 0–100, and text lengths are bounded.

Configured-source jobs classify records singly. Natural-language jobs classify records in batches of eight to reduce API calls.

### AI request safety and performance

- Default primary model: `openai/gpt-oss-20b` (Groq)
- Minimum worker interval: six seconds between request starts per provider
- Serialized request queue within the worker process
- Maximum retries: three by default, configurable from zero to ten
- Temporary transport, timeout, HTTP 429, and HTTP 5xx retries
- `Retry-After` support
- 45-second API timeout
- JSON-object response mode
- Low-temperature requests (`0.1`)
- Fixed HTTPS endpoints for Groq, Gemini, and optional OpenAI
- Unapproved endpoints and cross-provider key reuse are rejected

The key remains server-only in the worker environment.

### Deduplication

Research results are deduplicated in two stages:

1. Within a collected job run, by normalized DOI, canonical URL, or source ID.
2. Across existing workspace results, inside `save_research_opportunity()` using an advisory transaction lock.

The database preserves an existing opportunity instead of overwriting it. Repeated scans therefore preserve status, private notes, AI fields, and manually edited outreach drafts.

## 7. Worker job lifecycle

1. The web route validates the authenticated role and enqueues a job through `request_research_job()`.
2. The worker poller calls `enqueue_due_schedules()`.
3. The worker atomically claims at most its configured batch size with `SKIP LOCKED`.
4. Stale running claims older than thirty minutes are requeued or marked failed at the attempt limit.
5. A stale/archived workspace or disabled source produces a `blocked` result.
6. The worker executes either a natural-language plan or a configured source.
7. Provider/API errors become failed, partial, blocked, pending, or rate-limited outcomes.
8. Records are normalized and deduplicated.
9. Records pass through OpenAI classification.
10. Relevant records are saved through the transaction-locked database function.
11. Job counts and result details are persisted and displayed in the UI.

Partial natural-language runs complete with `failed`/`partial_research_failure` status when at least one source succeeds but another source fails. This preserves successful additions while explicitly reporting source failures.

API Anything `blocked`, `rate`, and `pending` outcomes are terminal operational states for that attempt. The worker does not bypass blocks, switch tiers, browse through a browser session, or poll undocumented pending jobs.

## 8. Security and trust boundaries

- Supabase RLS scopes browser reads and permitted mutations.
- The service-role key is restricted to the worker.
- OpenAI data is restricted to the worker.
- Browser clients cannot directly edit AI scores, classification fields, raw records, or worker queue fields.
- Workspace archival restricts active reads and collection.
- API Anything operations are read-only, tier 1, locally cataloged, and schema validated.
- Official providers use fixed public endpoints.
- All source and AI text is treated as untrusted content.
- Search and result text are bounded.
- Credentials and secret-like argument names are rejected.
- AI classifications are suggestions and may contain factual uncertainty.
- Outreach drafts are not sent automatically.
- Workspace administrators verify source terms and permitted use.

## 9. Deployment model

### Web application

Deploy to Vercel or another Next.js host with:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

Never place worker or OpenAI secrets in these public variables.

### Worker

Deploy the Node worker separately on a persistent host with:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY`, optional `GEMINI_API_KEY`, optional explicitly enabled `OPENAI_API_KEY`
- Optional model, retry, polling, batch, Crossref, and API Anything settings

The worker must retain API Anything's installed catalog and is run as a long-lived process or one-off smoke job.

### Database

Apply migrations with the Supabase CLI in review order and test RLS before production use. Existing databases must preserve seeded workspaces and memberships; migrations do not create Auth users.

Workspace member additions require migration `20261201153000_workspace_member_management_repair.sql`. It repairs the missing-workspace distinction in `add_workspace_member()` and adds `grant_workspace_member_all_workspaces()` for a guarded all-workspaces operation.

After applying migrations, redeploy the web application so Vercel serves the repaired `/api/workspaces/[id]/members` route. The Next route is present in the production build; a 404 with no JSON body generally indicates an old/stale deployment or unmatched deployment route, while a JSON 404 from this endpoint indicates a missing account/workspace result returned by the Supabase RPC.

## 10. Testing and verification

Vitest covers:

- Lead CSV escaping and formula protection
- Workspace/source schema validation
- API Anything catalog and JSON-schema validation
- Record normalization
- Official provider response mocks
- OpenAI pacing and retry behavior
- Research planning and classification
- Worker deduplication and partial progress
- Disabled and archived workspaces
- Blocked, pending, and rate-limited outcomes

Supabase SQL tests verify RLS, tenant isolation, direct-write restrictions, worker RPC service-role grants, archive behavior, and last-admin protections.

Before production use, run:

```sh
npm run typecheck
npm test
npm run lint
npm run build
npx supabase test db
```

The repository's [testing guide](TESTING.md) describes manual two-user/two-workspace isolation checks. The [deployment guide](DEPLOYMENT.md) describes Supabase, Vercel, worker, and credential setup.


### Multi-provider AI configuration

Use `.env.worker.example` as the configuration reference. Groq is primary, Gemini is the optional fallback, and OpenAI requires `AI_ALLOW_PAID_PROVIDERS=true` plus explicit selection. Provider names, models, and keys are independent. Configure model identifiers supported by your account. Never copy keys into documentation or Vercel. Rate limits trigger provider cooldown (honoring Retry-After; one hour when no reset hint is available), while invalid credentials disable the provider until restart. Unclaimed jobs remain queued while all providers are unavailable. An in-flight failed job retains the existing failure/rate-limited status and must be retried through the existing job workflow; automatic database requeue is not introduced. Existing deduplication remains unchanged. Review each enabled provider’s data handling and quota/billing terms before use; the OpenAI opt-in does not enforce billing settings on Groq or Gemini. Run `npm test -- --run` and `npm run worker:once` on the full repository after configuring private credentials.
