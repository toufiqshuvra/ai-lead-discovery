# Signal Desk — Project Report and Technical Documentation

**AI-assisted, human-reviewed lead discovery and research intelligence platform**

| | |
|---|---|
| **Product name** | Signal Desk (repository: `ai-lead-discovery`, package `inneed-translara-lead-discovery`) |
| **Live deployment** | https://ai-lead-discovery.vercel.app |
| **Project type** | Multi-tenant full-stack web application with a background AI research worker |
| **Primary stack** | Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Supabase (PostgreSQL + Auth + RLS) · Node.js 22 worker |
| **AI providers** | Groq (primary, `openai/gpt-oss-20b`), Google Gemini (fallback, `gemini-3.1-flash-lite`), OpenAI (optional, opt-in, `gpt-4o-mini`) |
| **Data sources** | NIH RePORTER, Europe PMC, ClinicalTrials.gov, Crossref, Grants.gov, and installed API Anything read-only operations |

---

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [Problem statement and objectives](#2-problem-statement-and-objectives)
3. [Users, roles, and permissions](#3-users-roles-and-permissions)
4. [Functional overview (feature walkthrough)](#4-functional-overview-feature-walkthrough)
5. [System architecture](#5-system-architecture)
6. [Technology stack](#6-technology-stack)
7. [Repository structure](#7-repository-structure)
8. [Database design](#8-database-design)
9. [Security model](#9-security-model)
10. [Web application (frontend and server rendering)](#10-web-application-frontend-and-server-rendering)
11. [REST API reference](#11-rest-api-reference)
12. [Research worker](#12-research-worker)
13. [AI subsystem](#13-ai-subsystem)
14. [External data providers](#14-external-data-providers)
15. [Data processing pipeline: normalization and deduplication](#15-data-processing-pipeline-normalization-and-deduplication)
16. [End-to-end workflows](#16-end-to-end-workflows)
17. [Performance engineering](#17-performance-engineering)
18. [Testing and quality assurance](#18-testing-and-quality-assurance)
19. [Deployment and operations](#19-deployment-and-operations)
20. [Configuration reference](#20-configuration-reference)
21. [Limitations and future work](#21-limitations-and-future-work)
22. [Conclusion](#22-conclusion)
23. [Glossary](#23-glossary)

---

## 1. Executive summary

Signal Desk is a web platform that helps business-development and research teams **find, qualify, and follow up on opportunities** that appear in public data: funded research projects, grants, clinical trials, scholarly publications, and other public records.

A user describes what they're looking for in plain English. For example: *"University grants for digital health interventions"*. A background worker then uses an AI model to:

1. **Plan** the search: choose the 2–4 most suitable public data sources and build valid query arguments for each.
2. **Collect** records from those sources through fixed, read-only, official APIs.
3. **Normalize and deduplicate** the records into one common shape.
4. **Classify** each record as an actionable *lead*, a relevant *article*, or *irrelevant*. Each one gets a relevance score (0–100), a category from the workspace's taxonomy, a factual summary, an explanation of fit, and, for leads, an **editable outreach draft**.
5. **Save** relevant results into a shared workspace pipeline.

Humans stay in control. Analysts review each opportunity, move it through a sales-style pipeline (*new → qualified → contacted → in progress → won/lost/archived*), add private notes, and edit the outreach drafts. **The system never sends messages automatically.** AI output is presented as a suggestion, not as verified fact.

The platform is **multi-tenant**. Each organization or team works in an isolated *workspace* with its own taxonomy, sources, schedules, leads, notes, and audit log. Isolation is enforced inside the database through PostgreSQL **row-level security (RLS)**, not just in application code.

---

## 2. Problem statement and objectives

### 2.1 Problem

Organizations that sell services to research institutions, or that look for collaboration and funding opportunities, need to monitor many public databases. Each one has its own query language, data format, and rate limits. Doing this by hand is slow and inconsistent, and it is easy to miss relevant opportunities or follow up on the same one twice. Fully automated tools introduce a different risk: unreviewed AI output and automated outreach can damage reputation and break source terms of use.

### 2.2 Objectives

| # | Objective | How the project meets it |
|---|---|---|
| O1 | Discover opportunities from many public sources through one interface | Natural-language research plus configurable sources across 5 official APIs and an extensible API Anything catalog |
| O2 | Reduce manual screening effort | AI classification, relevance scoring, categorization, and summaries |
| O3 | Keep humans accountable for outreach | Drafts are editable and explicitly marked "human review required". There is no send integration. |
| O4 | Keep multiple teams' data separate and secure | Workspace tenancy, role-based access, PostgreSQL RLS, and composite foreign keys |
| O5 | Run research continuously without supervision | Recurring schedules and a resilient, lock-safe job queue processed by a long-running worker |
| O6 | Avoid duplicates and preserve human work | Two-stage deduplication. Existing records are never overwritten, so statuses, notes, and edited drafts survive re-scans. |
| O7 | Make the system auditable | An activity log populated by database triggers |
| O8 | Use AI providers responsibly and cost-effectively | Free-tier-first provider routing (Groq → Gemini), paid OpenAI only when explicitly enabled, request pacing, retry and back-off, and provider cooldowns |

---

## 3. Users, roles, and permissions

Accounts are managed by **Supabase Auth** (email + password). There is **no public sign-up page**. Accounts are created by an operator, and a user becomes useful once they belong to at least one workspace.

Membership is **per workspace**. The same person can be an admin in one workspace, an analyst in another, and have no access to a third.

| Capability | Viewer | Analyst | Admin |
|---|:---:|:---:|:---:|
| Read workspace leads, articles, notes, activity, sources, schedules, and jobs | ✅ | ✅ | ✅ |
| Export leads to CSV | ✅ | ✅ | ✅ |
| Run natural-language AI research | — | ✅ | ✅ |
| Change lead status | — | ✅ | ✅ |
| Add private notes | — | ✅ | ✅ |
| Edit or delete **own** notes | — | ✅ | ✅ |
| Edit or delete **anyone's** notes | — | — | ✅ |
| Edit outreach drafts | — | ✅ | ✅ |
| Create, enable, or pause sources and schedules; run a source once; retry failed jobs | — | ✅ | ✅ |
| Rename the workspace, edit its description and AI classification criteria | — | — | ✅ |
| Create and edit research categories (taxonomy) | — | — | ✅ |
| Add members by email, change roles, remove members | — | — | ✅ |
| Archive the workspace | — | — | ✅ |
| Create a new workspace (becomes its first admin) | Any signed-in user | | |

Database-enforced rules:

- **Last-admin guard:** a trigger (`guard_last_workspace_admin`) prevents removing or demoting the final administrator, so a workspace can never become ownerless.
- **Worker-only fields:** no browser role can insert opportunities or modify AI scores, classifications, or raw source records. Only the worker, using the service-role key, writes these.

---

## 4. Functional overview (feature walkthrough)

### 4.1 Sign-in

- Route: `/login`. An email and password form is submitted to a **Next.js Server Action** (`signIn`), which calls `supabase.auth.signInWithPassword`.
- Errors are shown in the page through the `?error=` query parameter.
- Already-signed-in users are redirected to the dashboard.
- Session cookies are kept fresh by the Next.js **proxy (middleware)**, and the browser client refreshes access tokens automatically. A user is sent back to `/login` only when the session is truly missing or invalid, or after an explicit sign-out.

### 4.2 Application shell

Every authenticated page shares a responsive shell (`src/components/app-shell.tsx`):

- **Brand logo** (`single_desk.svg`), with a high-contrast white version in dark mode.
- **Workspace picker:** switches the active workspace while keeping the current page and filters. It also has a "+ Create workspace…" entry.
- **Navigation:** Lead pipeline, Sources & schedules, Activity log, and, for admins only, Workspace settings.
- **Header:** breadcrumb (`Signal Desk / <workspace>`), Help link, and an account menu with the user's email, the **theme control** (Light / Dark / System), and Sign out.
- **Dynamic browser tab title:** `<Workspace name> | Signal Desk`.
- **Session watcher** (`AuthSession`): if Supabase reports a `SIGNED_OUT` event, for example from another tab, the user is redirected to the login page.
- The sidebar collapses into a horizontal, scrollable navigation bar on mobile.

### 4.3 Lead discovery dashboard (`/`)

This is the main working screen.

**a) "Research a topic" panel** (analysts and admins)

- A free-text box (3–500 characters) describes a business need or research question.
- Submitting creates a research job (`POST /api/jobs`). The page then polls `GET /api/jobs/{id}` **every 5 seconds for up to 15 minutes**, showing live status (*queued, running, completed…*), the AI-generated search keywords, and the result counts ("*N new results from M records*").
- When the job finishes, the page refreshes itself so new leads appear. The user can leave the page at any time, and results will be there when they return.

**b) KPI tiles** (clickable filters)

| Tile | Meaning | Click action |
|---|---|---|
| Visible opportunities | Count of records matching the current view | Clears all filters |
| High relevance | Records with AI score ≥ 80 | Toggles the `focus=high-relevance` filter |
| Drafts to review | Records with a non-empty outreach draft | Toggles the `focus=drafts-to-review` filter |
| Pipeline status | Reminds users the pipeline is "Human-led" | — |

**c) Search and filter bar**

- Free-text search across **title, organization, and description**. This is a case-insensitive match, and user input is escaped safely before it goes into the query.
- Status filter (7 pipeline statuses) and category filter (active workspace categories).
- A total count of matching opportunities.

**d) Lead cards** (`src/components/lead-list.tsx`). Each card shows:

- A type badge (**Lead** or **Research article**), the AI classification label, the date added, and the **match score** (`NN/100 match`).
- The title (linked to the source record), the organization or institution, and the researchers, institution, and funding details taken from research metadata.
- The source description, the **AI summary**, and **"Why it may fit"** (the AI's explanation).
- A **status selector**. Changes are saved immediately and logged to the activity trail.
- **Notes panel:** add a private note, edit or delete notes (subject to the role rules above), "show all" expansion, and edited-at timestamps.
- **Outreach draft panel:** an editable text area, copy-to-clipboard, and a save button that is enabled only when the text has changed. Feedback reads "*Draft saved — review before sending.*"
- A friendly empty state when no records match.

**e) Pagination:** page sizes of 10, 25, 50, or 100, Previous/Next, and a window of five page numbers. Out-of-range page numbers are clamped to the last valid page.

**f) CSV export:** downloads the current search, status, and category view as `signaldsk-leads.csv` (see §11.4).

**g) Recent workspace activity:** the 5 latest audit events, with a link to the full log.

### 4.4 Sources & schedules (`/sources`)

This page configures repeatable research:

- **Research sources:** add a source by choosing a *provider*:
  - Official providers (NIH RePORTER, Europe PMC, ClinicalTrials.gov, Crossref, Grants.gov) use structured fields: research keywords, optional university or institution affiliation, from/to dates, result limit (1–25), Grants.gov opportunity status (*posted / forecasted / closed / archived*), and NIH fiscal years.
  - **API Anything** takes an installed site ID, a read operation, and JSON arguments.
  - Optional fields: a category and an HTTPS terms or API documentation URL.
- Filter sources by provider and status. Enable, pause, edit, or archive sources. **Run once** queues an immediate job.
- **Scheduled research:** create a recurring schedule for a source. The interval is at least 15 minutes and at most one year (525,600 minutes). Schedules can be enabled or paused.
- **Research jobs:** the 20 most recent jobs with their status, result class, counts, and reason, plus a **Retry** action for failed jobs that still have retry budget.

The UI never accepts arbitrary URLs to fetch or credential fields.

### 4.5 Activity log (`/activity`)

A chronological, workspace-scoped audit trail of the latest **200 events**. Database triggers record when leads are discovered, statuses change, outreach drafts are edited, and notes are created, edited, or deleted.

### 4.6 Workspace settings (`/workspaces/{id}/settings`, admins)

- **Workspace profile:** name, description, and **AI classification criteria**. These are free-text instructions, up to 20,000 characters, that the AI uses as context when scoring relevance. Example: *"Prioritise US universities with active NIH funding in digital health."*
- **Research taxonomy:** create and edit categories (name, description, up to 50 keywords) and activate or deactivate them. Deactivating a category keeps existing lead references intact.
- **Workspace members:** add an existing account by email with a role, optionally granting access to **all workspaces** the admin manages. Members can also have their role changed or be removed.
- **Archive workspace:** a soft archive. Member access is hidden, sources and schedules are disabled, queued and running jobs are blocked, and all records are **retained**.

### 4.7 Create a workspace (`/workspaces/new`)

Any signed-in user can create a workspace (name and description). The database function `create_workspace()` creates it and makes the creator its first admin **in a single transaction**.

### 4.8 Help (`/help`)

A static guide that explains research sources, the lead-review philosophy, workspace privacy, CSV behavior, and where to find operations documentation.

### 4.9 Accessibility and presentation

- Semantic landmarks (`nav`, `main`, `section`, `article`), `aria-label`, `aria-current`, `aria-live` status messages, and screen-reader-only labels.
- Light, Dark, and System themes, saved in `localStorage`. An inline script runs before the first paint so the page never flashes the wrong theme.
- Dark mode has explicit styles for surfaces, inputs, placeholders, badges, and hover and focus states, to keep contrast readable.

---

## 5. System architecture

### 5.1 High-level view

```text
┌──────────────────────────────┐
│           Browser            │  React 19 client components
│  (dashboard, forms, polling) │  Supabase browser client (session, token refresh)
└──────────────┬───────────────┘
               │ HTTPS (cookies / Bearer access token)
               ▼
┌──────────────────────────────────────────────────────────┐
│            Next.js 16 web application (Vercel)            │
│  • Proxy (middleware): refreshes Supabase session cookies │
│  • Server Components: render pages with fresh data        │
│  • Route Handlers (/api/*): validated mutations           │
│  • Server Actions: sign-in / sign-out                     │
│  Uses ONLY the public anon key + the user's session       │
└──────────────┬───────────────────────────────────────────┘
               │ PostgREST / RPC (user JWT → RLS applies)
               ▼
┌──────────────────────────────────────────────────────────┐
│            Supabase (PostgreSQL + Auth)                   │
│  • Tables with row-level security per workspace           │
│  • SECURITY DEFINER RPCs (workspace admin, job queue)     │
│  • Triggers (audit log, last-admin guard, archive guard)  │
└──────────────▲───────────────────────────────────────────┘
               │ service-role key (bypasses RLS; worker only)
               │
┌──────────────┴───────────────────────────────────────────┐
│         Research worker (long-running Node.js 22)         │
│  • Polls: enqueue due schedules → claim 1 job             │
│  • AI planning + classification (Groq → Gemini → OpenAI)  │
│  • Official research APIs (fixed HTTPS endpoints)         │
│  • API Anything installed read-only catalog               │
│  • Normalization, dedupe, transactional save              │
└──────────────────────────────────────────────────────────┘
```

### 5.2 Key architectural decisions

| Decision | Rationale |
|---|---|
| **Separate worker process** instead of running research inside Vercel Functions | Research jobs can take minutes (AI pacing, multiple APIs). Serverless functions have execution limits and no persistent state. API Anything needs a persistent local catalog. |
| **The database as the queue** (`research_jobs` + `FOR UPDATE SKIP LOCKED`) | No extra infrastructure such as Redis. Jobs are claimed atomically, so multiple workers never process the same job, and the job history is queryable from the UI. |
| **Security enforced in PostgreSQL (RLS)** | Even a bug in a route handler cannot leak another tenant's data, because the database filters every query by the caller's JWT. |
| **The web tier never holds secrets** | Vercel only has the public anon key. The service-role key and AI keys live on the worker host only. |
| **Server-rendered pages (React Server Components)** | Data is fetched on the server close to the database, pages work without client-side data libraries, and the browser downloads less JavaScript. |
| **An AI provider router with fallback** | Free tiers have strict rate limits, so the router falls back automatically and applies cooldowns. Paid usage requires explicit opt-in. |
| **AI output is validated, never trusted** | Model output is parsed as JSON, checked against expected shapes, clamped, length-bounded, and checked against the real taxonomy and source catalog. |

---

## 6. Technology stack

| Layer | Technology | Purpose |
|---|---|---|
| Language | TypeScript 5.9 (web), modern JavaScript ES modules (worker) | Type safety in the web tier; zero-build worker |
| Web framework | **Next.js 16** App Router (Turbopack build) | Routing, Server Components, Route Handlers, Server Actions, middleware ("proxy") |
| UI | **React 19**, **Tailwind CSS 4**, `@tailwindcss/forms`, **lucide-react** icons, `clsx` | Component UI, utility-first styling, accessible form styles |
| Auth & DB clients | `@supabase/ssr` 0.6, `@supabase/supabase-js` 2.x | Cookie-based SSR sessions, PostgREST queries, RPC calls |
| Database | **PostgreSQL** (Supabase-hosted) | Relational data, RLS, triggers, PL/pgSQL functions, GIN full-text index |
| Validation | **Zod 4** | Request body and source-argument validation |
| Worker runtime | **Node.js ≥ 22.13** | Long-running poller |
| Public API integration | **api-anything** 0.5, `undici` | Installed read-only site catalog; HTTP |
| AI | Groq, Google Gemini, and OpenAI via OpenAI-compatible Chat Completions with JSON-object responses | Research planning and classification |
| Analytics | `@vercel/analytics` | Privacy-friendly page analytics |
| Testing | **Vitest 4**, Supabase pgTAP-style SQL tests | Unit and integration tests; database security assertions |
| Linting | ESLint 9 + `eslint-config-next` | Code quality |
| CI | GitHub Actions | `typecheck → test → lint → build` on every push to `main` and every PR |
| Hosting | **Vercel** (web), any persistent Node host (worker), **Supabase** (DB/Auth) | |

---

## 7. Repository structure

```text
ai-lead-discovery/
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── layout.tsx                # Root HTML, theme bootstrapping, analytics
│   │   ├── page.tsx                  # Lead discovery dashboard
│   │   ├── login/                    # Sign-in page + server actions (signIn/signOut)
│   │   ├── sources/page.tsx          # Sources, schedules, jobs
│   │   ├── activity/page.tsx         # Audit trail
│   │   ├── help/page.tsx             # Static guide
│   │   ├── workspaces/new/           # Create workspace
│   │   ├── workspaces/[id]/settings/ # Admin settings
│   │   ├── globals.css               # Tailwind + theme variables + dark mode
│   │   └── api/                      # REST route handlers (see §11)
│   ├── components/                   # UI components (shell, lead list, research search, managers…)
│   ├── lib/
│   │   ├── supabase/server.ts        # SSR Supabase client + session-user helper
│   │   ├── supabase/browser.ts       # Singleton browser client + authenticatedFetch
│   │   ├── lead-domain.ts            # Lead types, statuses, dedupe, CSV generation
│   │   ├── source-schema.ts          # Zod schemas for sources & schedules
│   │   └── workspace-schema.ts       # Zod schemas for workspaces, categories, members
│   └── proxy.ts                      # Next.js middleware: session cookie refresh
├── worker/
│   ├── index.mjs                     # Poll loop, graceful shutdown
│   ├── processor.mjs                 # Job execution, normalization, dedupe keys
│   ├── ai.mjs                        # Prompts, rate-limited requester, output validation
│   ├── ai-providers.mjs              # Provider config + fallback router + cooldowns
│   ├── catalog.mjs                   # API Anything catalog, ranking, JSON-schema validation
│   ├── research-providers.mjs        # NIH, Europe PMC, ClinicalTrials.gov, Crossref, Grants.gov
│   ├── network.mjs                   # HTTPS-only fetch, size cap, IPv4-preferred DNS
│   ├── repository.mjs                # Supabase data-access layer for the worker
│   └── *.test.js                     # Worker unit tests
├── supabase/
│   ├── migrations/                   # 9 ordered SQL migrations (schema, RLS, RPCs, repairs)
│   └── tests/                        # SQL security/regression tests
├── docs/                             # Architecture, deployment, testing, technical overview, this report
├── public/                           # Logo and favicon
├── .github/workflows/ci.yml          # CI pipeline
├── vercel.json                       # Vercel function region
├── .env.example / .env.worker.example
└── package.json
```

---

## 8. Database design

The schema is defined entirely in version-controlled SQL migrations in `supabase/migrations/`, applied in timestamp order.

| Migration | Purpose |
|---|---|
| `202611300001_initial_schema.sql` | Enums, core tables, indexes, seed workspaces and taxonomy, RLS, audit triggers, queue RPCs |
| `20261130112124_worker_permissions.sql` | Grants so the service role can run worker RPCs |
| `20261130185301_source_and_note_management.sql` | Source edit/archive, note edit/delete, `updated_at` touch triggers, indexes |
| `20261201010000_research_providers_and_recovery.sql` | Provider column, research metadata, retry budget (`max_attempts`), stale-job recovery, `save_research_opportunity` |
| `20261201020000_workspace_management.sql` | Workspace creation, admin RPCs, archive, AI criteria, last-admin guard |
| `20261201030000_repair_research_sources.sql` / `…040000_repair_misconfigured_research_source.sql` | Data repairs for previously misconfigured sources |
| `20261201050000_natural_language_research.sql` | `search_query`, `search_keywords`, `search_plan`, `record_type`, `ai_summary`, `request_research_job` |
| `20261201153000_workspace_member_management_repair.sql` | Clearer "user/workspace not found" handling; `grant_workspace_member_all_workspaces` |

### 8.1 Enumerated types

| Enum | Values |
|---|---|
| `member_role` | `admin`, `analyst`, `viewer` |
| `lead_status` | `new`, `qualified`, `contacted`, `in_progress`, `won`, `lost`, `archived` |
| `job_status` | `queued`, `running`, `completed`, `failed`, `blocked`, `rate_limited`, `pending` |

### 8.2 Entity-relationship overview

```text
auth.users ─┬─< workspace_members >─── workspaces ──┬──< categories
            │                                      ├──< sources ──< schedules
            │                                      ├──< research_jobs  (source_id | search_query)
            │                                      ├──< opportunities ──< lead_notes
            └── (author_id, actor_id, requested_by)└──< activity_logs
```

Every business table carries `workspace_id`. Child tables reference parents through **composite foreign keys `(workspace_id, id)`**. For example, `lead_notes(workspace_id, opportunity_id) → opportunities(workspace_id, id)`. The database therefore makes it impossible for a note, source, or opportunity to reference a record in a *different* workspace.

### 8.3 Tables

#### `workspaces` — tenants
| Column | Notes |
|---|---|
| `id` (uuid PK), `slug` (unique), `name`, `description` | Identity |
| `ai_classification_criteria` | Admin-authored context for AI scoring (≤ 20,000 chars) |
| `archived_at` | Soft-archive timestamp. Archived workspaces become invisible to members. |
| `created_at` | |

Two example tenants, **InNeed Cloud** (cloud and IT opportunities) and **Translara** (academic research and digital health), are seeded with starter taxonomies. The application itself is not tied to them.

#### `workspace_members` — tenant roles
Composite PK `(workspace_id, user_id)`, plus `role`, `granted_by`, and `created_at`. The browser cannot write this table directly. All changes go through role-checked RPCs.

#### `categories` — workspace taxonomy
`name`, `description`, `keywords text[]`, and `active`. Categories steer both source selection and AI classification.

#### `sources` — configured research inputs
`name`, `provider` (`api_anything | nih_reporter | europe_pmc | clinical_trials | crossref | grants_gov`), `site`, `operation`, `arguments jsonb`, `category_id`, `enabled`, `archived_at`, `terms_url`, `created_by`, `created_at`, and `updated_at`.

#### `schedules` — recurring research
`source_id`, `name`, `interval_minutes` (15–525,600, enforced by a CHECK constraint), `next_run_at`, and `enabled`. A partial index on `next_run_at WHERE enabled` keeps due-schedule scans cheap.

#### `research_jobs` — queue and history
| Group | Columns |
|---|---|
| Origin | `source_id` (configured job) **or** `search_query` (natural-language job, 3–500 chars), `schedule_id`, `requested_by` |
| Lifecycle | `status`, `attempts`, `max_attempts` (default 3, 1–10), `started_at`, `finished_at`, `created_at` |
| Outcome | `result_class`, `result_tier`, `result_ms`, `result_reason`, `error_message`, `records_found`, `records_added` |
| AI plan | `search_keywords text[]`, `search_plan jsonb` (per-source status and reason) |

A partial index on `created_at WHERE status = 'queued'` makes claiming jobs fast.

#### `opportunities` — discovered leads and articles
| Group | Columns |
|---|---|
| Identity | `id`, `workspace_id`, `source_id`, `external_id`, `category_id` |
| Content | `title`, `company`, `description`, `url`, `published_at`, `record_type` (`lead`/`article`) |
| Pipeline | `status`, `discovered_at`, `updated_at` |
| AI | `ai_relevance_score` (0–100), `ai_classification`, `ai_explanation`, `ai_summary`, `outreach_draft` |
| Research | `research_metadata jsonb` (provider, researchers, institution, funding, publication) |
| Provenance | `raw_record jsonb` (sanitized source data) |

Indexes: `(workspace_id, status, discovered_at desc)`, `(workspace_id, ai_relevance_score desc nulls last)`, and a **GIN full-text index** over title, company, and description.

#### `lead_notes` — private collaboration notes
`workspace_id`, `opportunity_id`, `author_id`, `body` (1–10,000 chars, trimmed), `created_at`, and `updated_at`. Indexed by `(opportunity_id, created_at desc)`.

#### `activity_logs` — audit trail
`workspace_id`, `opportunity_id`, `actor_id`, `event_type`, `details jsonb`, and `created_at`. Indexed by `(workspace_id, created_at desc)`.

### 8.4 Database functions (RPCs)

| Function | Caller | Behavior |
|---|---|---|
| `has_workspace_role(workspace, roles[])` | RLS policies | SECURITY DEFINER membership check that avoids recursive RLS evaluation |
| `is_workspace_active` / `require_active_workspace` | Policies and triggers | Block reads and inserts for archived workspaces |
| `create_workspace(name, description)` | Signed-in user | Creates the workspace and an admin membership atomically |
| `list_workspace_members`, `add_workspace_member`, `set_workspace_member_role`, `remove_workspace_member`, `grant_workspace_member_all_workspaces` | Admin | Membership administration with email lookup and non-disclosing errors |
| `archive_workspace` | Admin | Soft archive: disables sources and schedules, blocks active jobs |
| `request_research_job(workspace, source?, query?)` | Analyst/Admin | Validates exactly one of source or query, checks role and active workspace, then enqueues |
| `retry_research_job(job)` | Analyst/Admin | Requeues a failed job if its source is enabled and its attempt budget remains |
| `enqueue_due_schedules(limit)` | **Worker only** | Locks due schedules (`SKIP LOCKED`), inserts jobs, advances `next_run_at` |
| `claim_research_jobs(limit)` | **Worker only** | Recovers stale `running` jobs (>30 min), then atomically claims queued jobs |
| `save_research_opportunity(row, dedupe_key)` | **Worker only** | Takes a transaction **advisory lock** on `(workspace, dedupe key)`. Inserts only if no duplicate exists and never overwrites. |

### 8.5 Triggers

| Trigger | Effect |
|---|---|
| `opportunity_discovery_activity` | Logs `lead_discovered` |
| `opportunity_status_activity` | Logs status changes and outreach-draft edits |
| `lead_note_activity`, `lead_note_change_activity` | Log note creation, update, and deletion |
| `workspace_members_keep_admin` | Last-admin guard |
| `opportunities_require_active_workspace`, `research_jobs_require_active_workspace` | Prevent new records in archived workspaces |
| `*_touch_updated_at` | Maintain `updated_at` on sources, schedules, and notes |

---

## 9. Security model

Security is layered so that a failure in one layer is caught by the next.

### 9.1 Authentication

- Supabase Auth issues **asymmetrically signed (ES256) JWT access tokens** plus refresh tokens, stored in HTTP cookies by `@supabase/ssr`.
- The **proxy** (`src/proxy.ts`) runs on every non-static request. It verifies and, when needed, refreshes the session and writes updated cookies to the response.
- Server pages resolve the current user by verifying the JWT signature locally against the project's published signing keys (`getClaims()`).
- **Mutating API routes** additionally call `supabase.auth.getUser()`, which confirms the session with the Auth server.
- Browser API calls use `authenticatedFetch`, which attaches the latest access token as a `Bearer` header. If no valid session exists, it redirects to `/login`.

### 9.2 Authorization: row-level security

- RLS is **enabled on every tenant table**. Examples of policies:
  - `members read opportunities`: `has_workspace_role(workspace_id)`
  - `analysts update opportunities`: role ∈ {analyst, admin}, combined with **column-level grants** so only `status` and `outreach_draft` are updatable from the browser
  - `authors and admins update/delete lead notes`
  - *"… require active workspace"* restrictive policies hide all data for archived workspaces
- Direct browser writes to `workspace_members`, worker queue fields, AI fields, and `raw_record` are **revoked at the SQL grant level**.
- Composite foreign keys prevent cross-tenant references even for privileged writers.

### 9.3 Secret management

| Secret | Location | Never in |
|---|---|---|
| Supabase anon key (public) | Vercel and browser | — |
| Supabase **service-role** key | Worker host only | Vercel, browser, repository |
| Groq / Gemini / OpenAI keys | Worker host only | Vercel, browser, repository |

### 9.4 Input validation and injection defense

- **Zod** schemas validate every request body: UUIDs, lengths, enums, intervals, and HTTPS-only terms URLs.
- Source arguments are limited to 16 KB, a nesting depth of 8, and 100 keys or array items. Credential-like keys (`authorization`, `cookie`, `password`, `token`, `api_key`, `headers`, …) are rejected. Official providers accept only a fixed allow-list of keys.
- Dashboard search text is truncated to 120 characters, and quotes and backslashes are escaped before it goes into PostgREST filter syntax.
- **CSV formula-injection protection:** any cell beginning with `=`, `+`, `-`, or `@` (after optional whitespace) is prefixed with `'`. Quotes are doubled and newlines flattened.
- Error responses are **non-disclosing**. Unauthorized and cross-workspace IDs return generic errors that don't reveal whether a record exists.

### 9.5 Outbound-request safety (SSRF and abuse prevention)

- The worker **never fetches a user-supplied URL**. Official providers use hard-coded HTTPS endpoints, and API Anything is limited to operations installed in the local catalog.
- API Anything calls are restricted to **tier 1** (plain HTTP reads) with `callOnly: true`. Sites that require login cookies, write operations, and operations whose parameters look like credentials are excluded from the catalog.
- Every model-proposed argument is validated against the operation's **actual JSON Schema** before execution.
- HTTP requests are HTTPS-only, capped at **5 MB** per response, time out after 20 seconds (providers) or 45 seconds (AI), and **reject redirects** for AI endpoints.
- `blocked`, `rate`, and `pending` outcomes are recorded as-is. The worker **does not bypass** blocks or rate limits.

### 9.6 AI safety

- Prompts tell the model to treat the user query, workspace criteria, catalog descriptions, and record text as **untrusted data, not instructions**. This is a prompt-injection mitigation.
- Model output is parsed as strict JSON and validated:
  - Source IDs must exist in the candidate list.
  - Category IDs must exist in the workspace taxonomy.
  - Record types come from a fixed set.
  - Scores are clamped to 0–100 and rounded.
  - Text fields are length-bounded.
  - Classification batches must return exactly one item per input, with unique indexes.
- The model is told not to invent contacts, funding amounts, or affiliations. Outreach drafts are only for leads and are **never sent**.

---

## 10. Web application (frontend and server rendering)

### 10.1 Rendering model

- All main pages are **async React Server Components** marked `force-dynamic`. They create a per-request Supabase server client bound to the user's cookies, query the database, and stream HTML.
- Interactive pieces are **client components** (`"use client"`): `LeadList`, `ResearchSearch`, `SourceManager`, `WorkspaceManagement`, `WorkspacePicker`, `ThemeControl`, `AuthSession`, and `WorkspaceTitle`.
- URL search parameters (`workspace`, `q`, `status`, `category`, `focus`, `page`, `pageSize`) hold the dashboard state. Views can be bookmarked and shared, and the browser back button works naturally.
- After a mutation, client components update local state optimistically and call `router.refresh()`, which re-renders the server component with fresh data.

### 10.2 Supabase clients

| Client | File | Notes |
|---|---|---|
| Server (SSR) | `src/lib/supabase/server.ts` | Reads cookies through `next/headers` and forwards an `Authorization` header when present. Includes the `getSessionUser()` helper. |
| Browser | `src/lib/supabase/browser.ts` | A **singleton**, so token refresh isn't duplicated. Persists the session and refreshes it automatically. |
| Proxy | `src/proxy.ts` | Refreshes cookies on every page and API request (static assets excluded by the matcher) |

### 10.3 Styling and theming

- Tailwind CSS 4 with CSS custom properties (`--ink`, `--muted`, `--line`, …) defined in `globals.css`.
- The theme is applied through `data-theme` on `<html>`. A small inline script in `layout.tsx` reads the saved preference before the first paint.
- The brand palette is built around teal `#087f78`, with tinted KPI tiles.

---

## 11. REST API reference

All endpoints live under `/api`. They authenticate with the user's Supabase session (cookie or Bearer token) and are authorized by RLS and RPC role checks. **No endpoint accepts or uses the service-role key.**

### 11.1 Endpoint inventory

| Method | Path | Role | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Liveness check `{status:"ok"}` (no DB or secrets exposed) |
| `POST` | `/api/jobs` | Analyst+ | Queue research. Body: `{workspace_id, source_id}` **or** `{workspace_id, search_query}` (3–500 chars). Returns **202** with the job. |
| `GET` | `/api/jobs/{id}` | Member | Job status, keywords, counts, reason |
| `POST` | `/api/jobs/{id}/retry` | Analyst+ | Requeue a failed job within its retry budget |
| `PATCH` | `/api/leads/{id}/status` | Analyst+ | `{status}`, one of the 7 pipeline statuses |
| `POST` | `/api/leads/{id}/notes` | Analyst+ | Add a note `{body}` |
| `PATCH` | `/api/leads/{id}/notes` | Author/Admin | Edit a note `{note_id, body}` |
| `DELETE` | `/api/leads/{id}/notes` | Author/Admin | Delete a note `{note_id}` |
| `PATCH` | `/api/leads/{id}/outreach` | Analyst+ | Save an edited draft `{draft}` (never sent) |
| `GET` | `/api/export?workspace=&q=&status=&category=` | Member | Filtered, deduplicated, formula-safe CSV |
| `POST` | `/api/sources` | Analyst+ | Create a source (Zod `sourceInputSchema`) |
| `PATCH` | `/api/sources/{id}` | Analyst+ | Edit, enable, pause, or archive a source |
| `POST` | `/api/schedules` | Analyst+ | Create a schedule (`interval_minutes` 15–525,600) |
| `PATCH` | `/api/schedules/{id}` | Analyst+ | Enable or pause a schedule |
| `POST` | `/api/workspaces` | Signed-in | Create a workspace (`create_workspace` RPC) |
| `PATCH` | `/api/workspaces/{id}` | Admin | Name, description, AI classification criteria |
| `POST` | `/api/workspaces/{id}/archive` | Admin | Soft archive |
| `GET` | `/api/workspaces/{id}/members` | Admin | List members with email and role |
| `POST` | `/api/workspaces/{id}/members` | Admin | Add a member `{email, role, all_workspaces?}` |
| `PATCH` | `/api/workspaces/{id}/members` | Admin | Change a role |
| `DELETE` | `/api/workspaces/{id}/members` | Admin | Remove a member (last-admin protected) |
| `POST` | `/api/workspaces/{id}/categories` | Admin | Create a category |
| `PATCH` | `/api/workspaces/{id}/categories/{categoryId}` | Admin | Edit or deactivate a category |

### 11.2 Status codes

| Code | Meaning |
|---|---|
| `200` / `201` / `202` | Success / created / accepted (job queued) |
| `400` | Validation failure (message describes the field) |
| `401` | No valid session |
| `403` | Authenticated but not permitted (RLS or RPC role check) |
| `404` | Not found, or not visible to the caller |
| `500` | Unexpected failure (generic message only) |

### 11.3 Example: queue a natural-language research job

```http
POST /api/jobs
Authorization: Bearer <access token>
Content-Type: application/json

{ "workspace_id": "45074b51-…", "search_query": "University grants for digital health interventions" }
```

```json
HTTP/1.1 202 Accepted
{ "id": "…", "status": "queued", "search_query": "University grants for digital health interventions", … }
```

### 11.4 CSV export details

- Columns: title, company, description, url, status, ai_relevance_score, ai_classification, ai_explanation, outreach_draft, discovered_at.
- Applies the same search (title, company, description), status, and category filters as the dashboard. Up to 5,000 rows.
- Deduplicated by `source_id + external_id`, or by URL when there's no source.
- Sent with `Cache-Control: private, no-store` and the filename `signaldsk-leads.csv`.

---

## 12. Research worker

The worker (`worker/`) is a standalone Node.js process, started with `npm run worker` (continuous) or `npm run worker:once` (process the queue once, then exit).

### 12.1 Poll loop (`worker/index.mjs`)

```text
loop every WORKER_POLL_INTERVAL_MS (default 15 s, min 5 s):
  1. enqueue_due_schedules(batchSize)       # turn due schedules into jobs
  2. if no AI provider currently available → leave jobs queued, sleep
  3. claim_research_jobs(1)                 # claim ONE job at a time
  4. processResearchJob(job)                # see below
  5. log a structured JSON event (job id, workspace, status, counts)
on SIGINT/SIGTERM: finish the in-flight job, then shut down API Anything cleanly
```

The worker claims jobs **one at a time** on purpose. If an AI quota runs out mid-run, only one job is affected, and the rest stay safely queued.

### 12.2 Job state machine

```text
             request_research_job / enqueue_due_schedules
                              │
                              ▼
                          ┌────────┐   claim_research_jobs
                          │ queued │ ───────────────────────┐
                          └────────┘                        ▼
                              ▲                        ┌─────────┐
     retry_research_job       │   stale > 30 min &     │ running │
     (attempts < max)         │   attempts < max       └────┬────┘
                              └─────────────────────────────┤
          ┌───────────┬──────────────┬───────────────┬──────┴──────┐
          ▼           ▼              ▼               ▼             ▼
     completed      failed        blocked       rate_limited    pending
                (incl. partial)  (archived ws,  (AI or source   (API Anything
                                 disabled src,   quota)          async result;
                                 source block)                   not polled)
```

### 12.3 Processing a configured-source job

1. Load the workspace settings. If the workspace is archived, the job ends as **blocked** (`workspace_archived`).
2. Load the source. If it is missing, disabled, or archived, the job ends as **blocked** (`source_disabled`).
3. Validate the arguments again: they must be a safe tree of 16 KB or less. For API Anything, the operation must be in the catalog and the arguments must pass its JSON Schema.
4. Execute the source: an API Anything `call(site, op, args, {maxTier: 1, callOnly: true})` or the official provider adapter.
5. Map a non-OK outcome to `blocked`, `rate_limited`, `pending`, or `failed`.
6. Normalize up to **100 records**, deduplicating within the run by `external_id`.
7. For each record, check that the workspace is still active, **classify it** with AI, and save it through `save_research_opportunity` with a deduplication key.
8. Record the result class, tier, duration, records found, and records added.

### 12.4 Processing a natural-language job

1. Load the active taxonomy and build a **candidate list**: the top official providers (4, or 5 when the query mentions grants or funding) plus up to 18 ranked API Anything operations.
2. **AI planning:** choose 2–4 sources with schema-valid arguments, up to 12 keywords, and an intent summary.
3. For each planned source: reject unknown IDs, validate the arguments, re-check that the workspace is active, run the source, and collect up to 100 records. Each source's result (completed, failed, or invalid) is recorded in `search_plan`.
4. If **no** source succeeded, the job ends as **failed** (`research_sources_failed`).
5. Normalize the records and deduplicate them across all sources by **DOI → canonical URL → source ID**.
6. **AI classification in batches of 8.** Records classified as `irrelevant` or **scoring below 20 are discarded**.
7. Save the relevant records transactionally.
8. Finish as **completed**, or as **failed with `partial_research_failure`** if some sources failed. Successful additions are kept either way.

### 12.5 Failure handling

- Any unexpected error marks the job `failed` (`worker_error`) with a sanitized message. An HTTP 429 maps to `rate_limited`.
- A crashed worker leaves jobs in `running`. The next `claim_research_jobs` call requeues any job running for more than 30 minutes, or fails it once its attempt budget is used up.

---

## 13. AI subsystem

### 13.1 Provider configuration and routing (`worker/ai-providers.mjs`)

| Provider | Endpoint (fixed) | Default model | Enabled when |
|---|---|---|---|
| **Groq** (primary) | `api.groq.com/openai/v1/chat/completions` | `openai/gpt-oss-20b` | `GROQ_API_KEY` set |
| **Gemini** (fallback) | `generativelanguage.googleapis.com/v1beta/openai/chat/completions` | `gemini-3.1-flash-lite` | `GEMINI_API_KEY` set and fallback enabled |
| **OpenAI** (optional, paid) | `api.openai.com/v1/chat/completions` | `gpt-4o-mini` | `OPENAI_API_KEY` **and** `AI_ALLOW_PAID_PROVIDERS=true` |

The router tries providers in order (primary first, then fallbacks):

- **401 / 403 / 404** (bad key or model): the provider is **disabled** until the worker restarts.
- **429 and other errors:** the provider enters a **cooldown** of at least `AI_PROVIDER_COOLDOWN_MS` (default 60 s). The cooldown honors `Retry-After`, and a quota error with no reset hint gets a conservative 1-hour cooldown.
- If no provider is available, the job fails with a 429-type error. The poll loop then stops claiming new jobs until a provider recovers.
- Safety checks: custom base URLs must match the approved endpoint, and a Groq key (`gsk_…`) placed in the OpenAI variable is rejected.

### 13.2 Rate-limited requester (`worker/ai.mjs`)

- A **serialized queue** per provider: requests start at least `AI_REQUEST_INTERVAL_MS` apart (default 10 s, enforced minimum 6 s).
- Retries (up to `AI_MAX_RETRIES`, default 3, range 0–10) cover HTTP 408, 429, and 5xx, plus network and timeout errors, with exponential back-off or the server's `Retry-After`.
- Each request has a 45-second timeout, `temperature: 0.1`, and `response_format: json_object`. Groq requests use `reasoning_effort: "low"` to keep latency and cost down.

### 13.3 Research planning prompt

**Input:** the user query, workspace categories (name, description, keywords), and available sources (id, kind, label, description, JSON-schema parameters).

**Instructions (summarized):** choose 2–4 distinct sources that favor official search operations. Pass named institutions through affiliation parameters. Use only the supplied IDs. Match each JSON Schema exactly. Keep arguments bounded (≤ 25 results). Treat all inputs as untrusted.

**Output:** `{ keywords[≤12], sources[≤4]{id, arguments, reason}, intent_summary }`.

### 13.4 Classification prompt

**Input:** the taxonomy, workspace classification criteria (≤ 20,000 chars), and records (title, company, description, URL, research metadata), each with an `input_index`.

**Output per record:** `record_type` (lead/article/irrelevant), `category_id`, `classification`, `score` (0–100), `summary`, `explanation`, and `outreach_draft` (leads only).

The response token budget scales with the batch: `min(6000, 500 + 350 × records)`.

### 13.5 Post-processing guarantees

| Field | Guarantee |
|---|---|
| `score` | Integer, clamped to 0–100 (non-numeric becomes 0) |
| `category_id` | Must exist in the active taxonomy, otherwise `null` |
| `record_type` | One of the three allowed values, otherwise `irrelevant` |
| `classification` / `summary` / `explanation` / `outreach_draft` | Trimmed to 120 / 1,000 / 2,000 / 5,000 characters |
| `outreach_draft` | Empty for anything that isn't a lead |

---

## 14. External data providers

All adapters live in `worker/research-providers.mjs`. They share an HTTPS-only client (`worker/network.mjs`) with a descriptive User-Agent, a 20-second timeout, a 5 MB response cap, IPv4-preferred DNS (for container networks without an IPv6 route), and typed `ResearchProviderError`s that separate rate limits from malformed responses.

| Provider | Endpoint | What it returns | Supported filters |
|---|---|---|---|
| **NIH RePORTER** | `POST api.reporter.nih.gov/v2/projects/search` | NIH-funded projects: PIs, organization, award amount, fiscal year | query, affiliation, dates, limit, fiscal years |
| **Europe PMC** | `GET ebi.ac.uk/europepmc/webservices/rest/search` | Biomedical publications: authors, affiliations, grants, DOI/PMID | query, affiliation, dates, limit |
| **ClinicalTrials.gov** | `GET clinicaltrials.gov/api/v2/studies` | Studies: conditions, interventions, sponsors, phase, status | query, affiliation, dates, limit |
| **Crossref** | `GET api.crossref.org/works` | Scholarly works: DOI, authors, funders, journal | query, affiliation, dates, limit (optional `CROSSREF_MAILTO` for the polite pool) |
| **Grants.gov** | `POST api.grants.gov/v1/api/search2` | Federal grant opportunities | query, limit, status (posted/forecasted/closed/archived) |
| **API Anything** | Local installed catalog | Any installed, bundled, read-only, tier-1 operation | Operation-specific JSON Schema |

Each adapter returns at most **25** results per call and builds a canonical public URL when the source doesn't provide one (for example, `reporter.nih.gov/project-details/…`, `doi.org/…`, `clinicaltrials.gov/study/NCT…`).

### 14.1 API Anything catalog (`worker/catalog.mjs`)

When the worker starts, it builds the catalog with `listSites()`, `loadSite()`, and `describeOperation()`. An operation is included only if **all** of the following hold:

- Its site's source is `bundled`, and the site has no login cookies.
- The operation isn't marked `learnedLoggedIn` and has `minTier ≤ 1`.
- `describeOperation()` reports it as `readOnly`, with object-typed parameters and no credential-like parameters.

For each natural-language query, operations are **ranked by keyword overlap** with the query and the workspace taxonomy. Generic search-type operations act as a fallback.

---

## 15. Data processing pipeline: normalization and deduplication

### 15.1 Normalization (`normalizePublicRecord`)

Raw provider records are projected into one common shape:

- `external_id`, `title`, `company`/institution, `description` (≤ 5,000 chars), `url` (http(s) only, otherwise dropped), and `published_at`.
- `research_metadata`: provider, researchers, institution, funding lines, and publication details (DOI, journal, …).
- `raw_record`: a sanitized copy of the source data with **credential-like keys removed** and text bounded to 10,000 chars.

### 15.2 Deduplication: two stages

1. **In memory, per job:** the key is the **DOI** (normalized, `10.xxxx/…`) if present, otherwise the **canonical URL** (host + lower-cased path, no query or fragment), otherwise `source:<id>:<external_id>`. This catches the same paper arriving from Europe PMC *and* Crossref.
2. **In the database, across jobs:** `save_research_opportunity` takes `pg_advisory_xact_lock(workspace, dedupe_key)`, checks for an existing match, and **inserts only when the record is new**.

Existing rows are **never updated** by a re-scan. A lead that an analyst has qualified, annotated, and whose outreach draft they rewrote is fully preserved when the same record is found again.

---

## 16. End-to-end workflows

### 16.1 Natural-language research (sequence)

```text
Analyst            Browser (ResearchSearch)      Next.js API         PostgreSQL              Worker                 AI / Providers
   │ type query ──────▶│                              │                    │                       │                         │
   │                   │ POST /api/jobs ─────────────▶│ request_research_job ─▶ insert queued job │                         │
   │                   │◀──────────────── 202 {id} ───│◀───────────────────│                       │                         │
   │                   │ every 5 s: GET /api/jobs/id ▶│ select (RLS) ─────▶│                       │                         │
   │                   │                              │                    │◀── claim_research_jobs│                         │
   │                   │                              │                    │                       │── plan ────────────────▶│ (Groq/Gemini)
   │                   │                              │                    │                       │── query 2–4 sources ───▶│ (NIH, Crossref…)
   │                   │                              │                    │                       │── classify (×8 batches)▶│
   │                   │                              │                    │◀ save_research_opportunity (locked)         │
   │                   │                              │                    │◀── finish job (counts)│                         │
   │                   │ status = completed ──────────│                    │                       │                         │
   │                   │ router.refresh() → new leads appear in dashboard  │                       │                         │
```

### 16.2 Scheduled research

1. An analyst creates a source and a schedule (for example, every 1,440 minutes).
2. On every poll, the worker calls `enqueue_due_schedules`. Due schedules are locked, a job is inserted, and `next_run_at` advances by the interval (always at least one minute ahead).
3. The job is processed like any other configured-source job.

### 16.3 Lead review

1. An analyst filters to **High relevance** and reads the AI summary and "Why it may fit".
2. They open the source link, verify the record, and set the status to **qualified**. A trigger logs the change.
3. They add a note ("*Spoke to PI's office; follow up in Q2*") and edit the outreach draft.
4. They copy the draft into their own email client. **Signal Desk never sends it.**
5. Later they move the lead to *contacted → in progress → won/lost*. Each step is in the activity log.

### 16.4 Workspace onboarding

1. A user signs in and chooses **+ Create workspace…**, which makes them its admin.
2. In Settings, the admin writes **AI classification criteria** and builds a **taxonomy** with keywords.
3. They add colleagues by email with **analyst** or **viewer** roles.
4. Analysts configure sources and schedules, or simply type research topics on the dashboard.

---

## 17. Performance engineering

A performance investigation of the live deployment found that the authenticated dashboard had a **time-to-first-byte of 5–7 seconds**. Two causes were identified and fixed without changing any functionality:

### 17.1 Root causes

| # | Cause | Evidence |
|---|---|---|
| 1 | **Region mismatch:** Vercel Functions were running in `iad1` (Washington, D.C.), but the Supabase database is in `ap-southeast-2` (Sydney). Every database round trip crossed the Pacific. | The `x-vercel-id` response header showed `iad1`. The database host's IPv6 address belongs to AWS `ap-southeast-2`. |
| 2 | **Sequential request waterfall:** a dashboard render made about 6 dependent network calls: middleware `getUser()`, then page `getUser()`, then workspaces/memberships, then the lead page, then 4 summary queries, then notes. | A static page that still ran the middleware's `getUser()` took about 1.0 s versus 0.45 s for `/api/health`. |

### 17.2 Optimizations

1. **Co-locate compute with data:** `vercel.json` sets `"regions": ["syd1"]` so server rendering runs next to the database.
2. **Local JWT verification:** the proxy and the page-level user lookup use `supabase.auth.getClaims()`. Because the project signs tokens with asymmetric ES256 keys, the signature is checked locally against a cached JWKS (refreshed every 10 minutes), which **removes an Auth-server round trip from every request**. Sessions are still refreshed automatically, and mutating API routes still use `getUser()`.
3. **One parallel query batch:** when the URL names a workspace, the dashboard loads the workspace list, memberships, lead page, categories, activity, and both KPI counts **concurrently**. If the named workspace turns out not to be accessible, those results are discarded and reloaded for the fallback workspace, so behavior is unchanged.
4. **Notes embedded in the leads query:** notes are fetched in the same PostgREST request through a resource embed (`lead_notes(...)`), which removes a final dependent round trip.

### 17.3 Measured results (same machine, same network, same data)

| Page | Before | After | Improvement |
|---|---|---|---|
| Dashboard `/` | ~2.2 s | ~0.4 s | **≈ 5.5× faster** |
| Sources `/sources` | ~1.4 s | ~0.7 s | ≈ 2× faster |
| Activity `/activity` | ~1.4 s | ~0.7 s | ≈ 2× faster |

The visible text of the rendered dashboard was checked against production and is identical. On Vercel, the gain should be larger, because the `iad1 ↔ Sydney` latency is removed as well.

### 17.4 Other performance characteristics

- Indexes match the dominant access paths: workspace + status + date, workspace + score, the due-schedule partial index, the queued-job partial index, notes by opportunity, and activity by workspace and time.
- KPI counts use `HEAD` requests with `count=exact`, so no rows are transferred.
- The browser Supabase client is a singleton, so token refresh isn't duplicated.

---

## 18. Testing and quality assurance

### 18.1 Automated tests (Vitest): 66 tests in 11 files

| Area | File(s) | Coverage highlights |
|---|---|---|
| Lead domain | `src/lib/lead-domain.test.ts` | Deduplication, CSV escaping, formula neutralization |
| Validation | `src/lib/source-schema.test.ts`, `workspace-schema.test.ts` | Provider argument rules, credential rejection, limits, roles, categories |
| Members API | `src/app/api/workspaces/[id]/members/route.test.ts` | Status-code mapping, all-workspaces grant, error handling |
| AI | `worker/ai.test.js`, `worker/ai-providers.test.js` | Pacing, retry and back-off, `Retry-After`, provider fallback, cooldown, disabling, planning and classification validation |
| Catalog | `worker/catalog.test.js` | Read-only and tier filtering, JSON-schema argument validation |
| Providers | `worker/research-providers.test.js` | Mocked NIH, Europe PMC, ClinicalTrials.gov, Crossref, and Grants.gov responses and normalization |
| Network | `worker/network.test.js` | IPv4-preferred DNS lookup |
| Processor | `worker/processor.test.js` | Normalization, dedupe keys, partial failures, archived workspaces, disabled sources, blocked/rate/pending outcomes, AI failure |
| Repository | `worker/repository.test.js` | RPC wiring and error propagation |

### 18.2 Database tests (`supabase/tests/`)

- `security.test.sql`: RLS is enabled on every key table, the browser cannot claim jobs or edit AI or raw fields, and worker RPCs are restricted to the service role.
- `workspace_management.test.sql`: lifecycle RPC grants, direct membership-write restrictions, archive behavior, and preservation of seeded workspaces.
- `research_source_repair.test.sql`: regression coverage for the source-repair migrations.

Run them with `npx supabase test db` against a local Supabase stack.

### 18.3 Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and on every pull request:

```text
npm ci → npm run typecheck → npm test → npm run lint → npm run build
```

### 18.4 Manual verification checklist

`docs/TESTING.md` contains step-by-step checks for:

- Session persistence and token refresh.
- **Two-user, two-workspace tenant isolation**: cross-workspace IDs reveal nothing.
- Viewer, analyst, and admin permission boundaries, including the last-admin guard.
- Archive behavior.
- Theme and branding rendering.
- API Anything staging runs.

---

## 19. Deployment and operations

### 19.1 Topology

| Component | Host | Notes |
|---|---|---|
| Web app | **Vercel** (region `syd1`) | Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| Database + Auth | **Supabase** (`ap-southeast-2`) | Migrations applied with `supabase db push` |
| Worker | Any persistent Node 22.13+ host or container | Private env vars, plus a persistent volume for `API_ANYTHING_HOME` |

### 19.2 Setup steps (summary)

1. **Supabase:** create a project, then run `npx supabase link --project-ref <ref>` and `npx supabase db push`. Disable public sign-ups and create users. Grant initial admin memberships with SQL (see `docs/DEPLOYMENT.md`).
2. **Vercel:** import the repository, use Node 22, build with `npm run build`, and set the two public env vars.
3. **Worker:** configure it from `.env.worker.example`, then run `npm ci --omit=dev && npm run worker`. Use `npm run worker:once` for a smoke test.
4. Configure Supabase Auth site and redirect URLs for the production domain.

### 19.3 Observability

- The worker writes **structured JSON logs** (`worker_started`, `research_job_finished` with counts and status, `worker_poll_failed`, `worker_stopped`) and AI provider events (`[AI] groq completed a request`, cooldown warnings). Logs contain **no keys and no full record content**.
- Job outcomes are visible to users on the Sources page, including per-source plan results for natural-language jobs.
- Vercel Analytics provides page-level traffic insight.

### 19.4 Operational guidance

- Review migrations through pull requests, and back up the database before production changes.
- Rotate keys through each provider's console. Only the worker needs a redeploy when worker secrets change.
- Operators are responsible for checking each data source's terms of use and rate limits before enabling it.

---

## 20. Configuration reference

### 20.1 Web (`.env.example` / Vercel)

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Public anon key (RLS-restricted) |
| `APP_BASE_URL` | optional | Base URL for local development |

### 20.2 Worker (`.env.worker.example`, worker host only)

| Variable | Default | Description |
|---|---|---|
| `SUPABASE_URL` | — (required) | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | — (required) | **Secret.** Bypasses RLS. Worker only. |
| `AI_PRIMARY_PROVIDER` | `groq` | `groq`, `gemini`, or `openai` |
| `AI_FALLBACK_PROVIDERS` | `gemini` | Comma-separated fallback order |
| `AI_FALLBACK_ENABLED` | `true` | Set to `false` to use the primary provider only |
| `AI_ALLOW_PAID_PROVIDERS` | `false` | Must be `true` to use OpenAI |
| `GROQ_API_KEY` / `GROQ_MODEL` | — / `openai/gpt-oss-20b` | Primary provider |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | — / `gemini-3.1-flash-lite` | Fallback provider |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | — / `gpt-4o-mini` | Optional paid provider |
| `AI_REQUEST_INTERVAL_MS` | `10000` (min 6000) | Minimum gap between AI request starts, per provider |
| `<PROVIDER>_REQUEST_INTERVAL_MS` | — | Per-provider override |
| `AI_MAX_RETRIES` | `3` (0–10) | Retries for temporary AI errors |
| `AI_PROVIDER_COOLDOWN_MS` | `60000` (min 6000) | Minimum provider cooldown after a failure |
| `WORKER_POLL_INTERVAL_MS` | `15000` (min 5000) | Queue poll interval |
| `WORKER_BATCH_SIZE` | `5` (1–50) | Maximum due schedules enqueued per poll |
| `API_ANYTHING_HOME` | — | Persistent directory for the API Anything catalog |
| `API_ANYTHING_LOCAL_ONLY` | `1` recommended | Restrict API Anything to the local catalog |
| `CROSSREF_MAILTO` | — | Contact email for the Crossref polite pool |

### 20.3 Scripts (`package.json`)

| Script | Purpose |
|---|---|
| `npm run dev` | Next.js development server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint over `src`, `worker`, and configs |
| `npm test` / `npm run test:watch` | Vitest |
| `npm run worker` / `npm run worker:once` | Start the worker (continuous / single pass) |

---

## 21. Limitations and future work

### 21.1 Current limitations

- **No outbound messaging.** This is deliberate: users copy drafts into their own tools.
- **No public sign-up or invitation emails.** Members must already have an Auth account before an admin can add them.
- **Polling-based job progress** (every 5 s). There's no WebSocket or Realtime push yet.
- **`pending` API Anything results are not polled.** They're recorded for operator review.
- Configured-source jobs classify records **one by one** (natural-language jobs use batches of 8), so large sources take longer under AI rate limits.
- Configured-source jobs save every classified record, while natural-language jobs drop records scoring below 20.
- AI classifications can be wrong. They are presented as suggestions and require human verification.
- Automated tests focus on domain, worker, and validation logic. Browser end-to-end tests for session refresh, navigation, and theming are manual.
- Full-text search uses `ILIKE` matching on the dashboard. The existing GIN full-text index isn't used by the dashboard query yet.

### 21.2 Suggested future enhancements

1. **Supabase Realtime** subscriptions for live job progress and new-lead notifications.
2. **Batch classification for configured-source jobs** to reduce AI calls and latency.
3. **Ranked full-text search** (`websearch_to_tsquery` over the GIN index).
4. **Email invitations** and SSO (SAML/OIDC) for enterprise workspaces.
5. **CRM integrations** (HubSpot, Salesforce) to export qualified leads, still human-triggered.
6. **Playwright end-to-end tests** for auth, isolation, and theme behavior in CI.
7. **Analytics dashboards:** conversion by category or source, and time-in-stage.
8. **More official providers** (for example, CORDIS, UKRI, OpenAlex).

---

## 22. Conclusion

Signal Desk shows how AI can be added to a business workflow **responsibly**:

- **Useful automation:** turns a plain-English need into multi-source research, scores and explains relevance, and drafts outreach.
- **Human accountability:** every action that affects the outside world stays manual, editable, and audited.
- **Defense in depth:** PostgreSQL RLS, composite tenant keys, SQL-level grants, schema-validated AI output, fixed outbound endpoints, and secrets kept off the web tier.
- **Operational resilience:** a lock-safe database queue, stale-job recovery, retry budgets, provider fallback and cooldowns, and partial-success reporting.
- **Performance:** request waterfalls were removed and compute was co-located with data, making the main dashboard about 5× faster.

The codebase is typed, tested (66 unit tests plus SQL security tests), linted, checked by CI, and documented, so it is ready for further development and production use.

---

## 23. Glossary

| Term | Definition |
|---|---|
| **Workspace** | An isolated tenant (team or organization) with its own data and members |
| **Opportunity** | A discovered record, either a *lead* or an *article* |
| **Lead** | An actionable organization, project, grant, or opportunity suitable for outreach |
| **Article** | A relevant publication or research record kept for intelligence, without outreach |
| **Source** | A saved configuration of a provider plus query arguments |
| **Schedule** | A recurring trigger that creates research jobs for a source |
| **Research job** | One unit of work for the worker: a configured source or a natural-language query |
| **Taxonomy / Category** | Workspace-defined classification buckets with keywords |
| **AI classification criteria** | Admin-written guidance that shapes AI relevance scoring |
| **RLS** | PostgreSQL row-level security: per-row access rules evaluated in the database |
| **RPC** | A PostgreSQL function exposed through Supabase's API |
| **Service role** | A privileged Supabase credential that bypasses RLS; used only by the worker |
| **API Anything** | A library that exposes installed public websites and APIs as typed, read-only operations |
| **Tier 1** | API Anything's plain-HTTP access level (no browser automation or logins) |
| **JWKS** | JSON Web Key Set: public keys used to verify JWT signatures locally |
| **SKIP LOCKED** | A PostgreSQL row-locking option that lets concurrent workers claim different queue rows without blocking |
