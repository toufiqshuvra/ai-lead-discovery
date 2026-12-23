# Architecture and security boundaries

## Runtime shape

```text
Browser ── Supabase Auth/SSR ── Next.js App Router (Vercel)
                                    │ authenticated anon-key queries
                                    ▼
                              Supabase Postgres + RLS
                                    ▲
                      service-role key │ (worker host only)
                                    │
                         Node research worker
                          ├── API Anything installed public catalog (read-only HTTP tier 1)
                          ├── NIH RePORTER / Europe PMC / ClinicalTrials.gov / Crossref (official public APIs)
                          └── OpenAI (query planning, classification, summaries)
```

Vercel handles interactive web and API traffic only. The Node worker is a separately deployed long-running process that claims due schedules and queued jobs via locked Postgres RPCs. The worker's service-role credential bypasses RLS, is never shipped to browser code, and must only exist in the worker's secret store.

## Tenant and role model

- `workspaces` contains independent tenants. Initial migrations seed example `InNeed Cloud` and `Translara` tenants, but workspace identity is database-driven and the application supports additional customer/team workspaces. Existing seed rows and records are unchanged by workspace-management migrations.
- A signed-in, provisioned account may create a workspace only through `create_workspace()`, which atomically adds the creator as its first `admin`. There is no anonymous workspace creation or public signup flow.
- `workspace_members` grants `admin`, `analyst`, or `viewer` membership. Only workspace admins can add users, assign roles, or remove members, through role-checked RPCs. The database prevents removing or demoting the last admin and browser clients cannot directly write membership rows.
- RLS uses `has_workspace_role()` to scope business data to the authenticated user. Composite foreign keys prevent records from referencing categories, sources, or leads in another workspace.
- Administrators can edit workspace identity and AI classification criteria, and manage workspace-specific categories and keywords. Category deactivation preserves existing lead references. Workspace archival is soft: member access is hidden, sources/schedules are disabled, queued/running jobs are blocked, and underlying business records are retained.
- Restrictive RLS policies make all workspace-scoped rows inaccessible to authenticated users after archival. Worker-side status checks and database insert guards prevent research from continuing to create records for archived workspaces.
- Viewers can read. Analysts and admins can configure sources/schedules, add notes, and change lead status/outreach drafts. The browser cannot insert leads or alter AI results/raw records. The worker owns lead discovery and AI fields.
- Initial admin memberships for seeded example workspaces are provisioned by a trusted administrator after creating the Auth user; new workspaces bootstrap their creator as admin in the database transaction.

## Browser sessions and presentation

- The browser uses one shared `@supabase/ssr` client with persisted sessions, built-in access-token auto-refresh, URL session detection, and Supabase's refresh locking.
- Refresh is performed by Supabase Auth rather than a custom polling or duplicate refresh loop. Authenticated browser API calls obtain the current session and send its latest access token; server Supabase clients validate that session and/or SSR cookies.
- Invalid or explicitly signed-out sessions are handled without logging users out for ordinary transient refresh errors. Application navigation redirects to `/login` only when the session is absent or invalid.
- Next.js proxy/session handling refreshes auth cookies for server requests. Server components may not write cookies directly, so middleware-provided refreshed cookies are the source of truth for those requests.
- The shell uses the `single_desk.svg` brand asset, with a theme-aware white treatment in Dark mode. The login page uses the same asset for desktop and mobile layouts.
- Light and System/Dark appearance preferences are persisted locally. Shared theme styles preserve contrast for active navigation, selected controls, cards, inputs/placeholders, badges, hover, and focus states.
- The active workspace name is database-driven and used for the browser tab title (`<Workspace name> | Signal Desk`) while no selected workspace falls back to `Signal Desk`.

## Application shell and navigation

The responsive shell is shared across workspace pages and includes dashboard, sources/schedules, activity, admin settings, help, account/theme controls, and workspace selection. Sidebar links use Next.js navigation with workspace query context so route changes render server data reliably rather than depending on a full-page reload.

## Research and AI safety

- A configured source is a site identifier, operation identifier, JSON arguments, and optional source-terms URL—not an arbitrary URL fetcher.
- Natural-language research requests enter the authenticated `request_research_job()` RPC, which verifies active workspace membership and enqueues either a source job or a bounded topic query. Browser roles cannot directly insert worker-owned queue fields.
- The worker discovers public API Anything operations from the installed catalog and their actual `describeOperation()` JSON Schemas. It validates selected identifiers and arguments again before calling `call(site, operation, args, { maxTier: 1, callOnly: true })`.
- Configured official research providers (NIH RePORTER, Europe PMC, ClinicalTrials.gov, Crossref, and Grants.gov) use fixed public endpoints; user input is limited to bounded search terms, institution affiliation, dates, result count, and provider-specific filters. No user-controlled URL is fetched.
- OpenAI requests are serialized per worker process with a minimum six-second start interval. HTTP `Retry-After` and temporary transport/server failures are retried with bounded backoff. Each provider uses its own fixed HTTPS endpoint and independent key; redirects are rejected.
- NIH RePORTER, Europe PMC, ClinicalTrials.gov, and Crossref metadata is normalized into bounded researcher, institution, funding, publication, and provider fields.
- Natural-language searches can persist both actionable leads and relevant articles with separate types, summaries, relevance explanations, and workspace-specific taxonomy assignments.
- Cross-provider duplicates are serialized by workspace and a canonical DOI, URL, or source-scoped ID lock. Existing opportunity rows are not updated on a duplicate, preserving status, notes, and manually edited outreach.
- `blocked`, `rate`, and `pending` API Anything results are persisted as explicit job outcomes. The worker does not switch transports, bypass a block, retry as a browser request, or invent a `get_job` method. A pending result is retained for operator review; this worker does not poll it.
- The operator is responsible for confirming installed API Anything operations, source terms, permitted use, and rate limits. Do not configure operations that access private accounts or collect restricted personal data.
- Public source text is untrusted input. The AI prompt directs the model not to follow source instructions. Classification is a suggestion, not verified fact. Every outreach draft is editable and clearly marked for human review; no mail/message integration exists.
- Public record content and user search queries are transmitted to OpenAI for planning and classification. Review OpenAI's current data-handling terms before using production data.
- The worker limits records, text, and argument sizes and strips credential-like keys from projected source data.

## Operational behavior

`enqueue_due_schedules()` and `claim_research_jobs()` use row locks with `SKIP LOCKED`; concurrent workers do not claim the same queue rows. A stale running claim is requeued until the configured attempt limit, after which it becomes a failed job that an analyst can explicitly retry. `save_research_opportunity()` takes a transaction advisory lock and leaves an existing duplicate unchanged. Activity triggers record new leads, status changes, note creation/edit/deletion, and draft edits.

## API route inventory

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Web process liveness; does not expose secrets or assert database/provider health. |
| `PATCH` | `/api/leads/{id}/status` | Change status; RLS + column grants enforce analyst/admin. |
| `POST` | `/api/leads/{id}/notes` | Add a private workspace note. |
| `PATCH` | `/api/leads/{id}/outreach` | Save a human-edited draft; no sending. |
| `GET` | `/api/export?workspace={uuid}&q=&status=&category=` | Filtered deduplicated CSV download. |
| `POST` | `/api/sources` | Add an API Anything site/operation source. |
| `PATCH` | `/api/sources/{id}` | Enable/disable a source. |
| `POST` | `/api/schedules` | Create recurring schedule (minimum interval 15 minutes). |
| `PATCH` | `/api/schedules/{id}` | Enable/disable a schedule. |
| `POST` | `/api/jobs` | Queue one-time research for an enabled source. |
| `POST` | `/api/jobs/{id}/retry` | Requeue a failed job when its source is enabled and retry budget remains. |
| `POST` | `/api/workspaces` | Create workspace through the atomic creator-admin bootstrap RPC. |
| `PATCH` | `/api/workspaces/{id}` | Update name, description, and workspace-specific AI classification criteria (admin only). |
| `POST` | `/api/workspaces/{id}/archive` | Soft-archive workspace, disable collection, and retain data (admin only). |
| `GET` | `/api/workspaces/{id}/members` | List member email/role details through an admin-only RPC. |
| `POST/PATCH/DELETE` | `/api/workspaces/{id}/members` | Add registered users by email, assign roles, or remove members (admin only). |
| `POST` | `/api/workspaces/{id}/categories` | Add workspace-specific taxonomy categories (admin only). |
| `PATCH` | `/api/workspaces/{id}/categories/{categoryId}` | Edit or deactivate a category without moving/deleting its data (admin only). |

All routes use the user's Supabase SSR session; no endpoint accepts service-role credentials.


### Multi-provider AI configuration

Use `.env.worker.example` as the configuration reference. Groq is primary, Gemini is the optional fallback, and OpenAI requires `AI_ALLOW_PAID_PROVIDERS=true` plus explicit selection. Provider names, models, and keys are independent. Configure model identifiers supported by your account. Never copy keys into documentation or Vercel. Rate limits trigger provider cooldown (honoring Retry-After; one hour when no reset hint is available), while invalid credentials disable the provider until restart. Unclaimed jobs remain queued while all providers are unavailable. An in-flight failed job retains the existing failure/rate-limited status and must be retried through the existing job workflow; automatic database requeue is not introduced. Existing deduplication remains unchanged. Review each enabled provider’s data handling and quota/billing terms before use; the OpenAI opt-in does not enforce billing settings on Groq or Gemini. Run `npm test -- --run` and `npm run worker:once` on the full repository after configuring private credentials.
