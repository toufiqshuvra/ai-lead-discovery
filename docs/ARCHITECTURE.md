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
                          ├── API Anything (read-only HTTP tier 1)
                          └── OpenAI API (suggestions only)
```

Vercel handles interactive web and API traffic only. The Node worker is a separately deployed long-running process that claims due schedules and queued jobs via locked Postgres RPCs. The worker's service-role credential bypasses RLS, is never shipped to browser code, and must only exist in the worker's secret store.

## Tenant and role model

- `workspaces` contains independent `inneed-cloud` and `translara` tenants.
- `workspace_members` grants `admin`, `analyst`, or `viewer` membership. Signup does not create memberships.
- RLS uses `has_workspace_role()` to scope business data to the authenticated user. Composite foreign keys prevent records from referencing categories, sources, or leads in another workspace.
- Viewers can read. Analysts and admins can configure sources/schedules, add notes, and change lead status/outreach drafts. The browser cannot insert leads or alter AI results/raw records. The worker owns lead discovery and AI fields.
- Initial admin membership is intentionally bootstrapped by a trusted administrator using SQL after creating the Auth user; see [Deployment](DEPLOYMENT.md#provision-the-first-workspace-admin).

## Research and AI safety

- A configured source is a site identifier, operation identifier, JSON arguments, and optional source-terms URL—not an arbitrary URL fetcher.
- The worker calls the documented API Anything code API only: `call(site, operation, args, { maxTier: 1 })`. It does not enable writes, browser tiers, login, or credential capture.
- `blocked`, `rate`, and `pending` API Anything results are persisted as explicit job outcomes. The worker does not switch transports, bypass a block, retry as a browser request, or invent a `get_job` method. A pending result is retained for operator review; this worker does not poll it.
- The operator is responsible for confirming installed API Anything operations, source terms, permitted use, and rate limits. Do not configure operations that access private accounts or collect restricted personal data.
- Public source text is untrusted input. The AI prompt directs the model not to follow source instructions. Classification is a suggestion, not verified fact. Every outreach draft is editable and clearly marked for human review; no mail/message integration exists.
- Public record content is transmitted to the configured OpenAI API. Review provider data-handling settings before using production data.
- The worker limits records, text, and argument sizes and strips credential-like keys from projected source data.

## Operational behavior

`enqueue_due_schedules()` and `claim_research_jobs()` use row locks with `SKIP LOCKED`; concurrent workers do not claim the same queue rows. Lead upserts use `(workspace_id, source_id, external_id)` as a deduplication key. Activity triggers record new leads, status changes, note creation, and draft edits.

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

All routes use the user's Supabase SSR session; no endpoint accepts service-role credentials.
