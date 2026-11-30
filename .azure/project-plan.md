# Implementation Plan: InNeed Cloud + Translara BI Lead Discovery

## Objective

Build a deployable, multi-tenant lead research platform with a Next.js dashboard, Supabase
authentication/PostgreSQL/RLS, a separately deployed Node.js research worker, and human-reviewed
AI classifications and outreach drafts.

## Architecture

- **Web:** Next.js App Router, TypeScript, Tailwind CSS, Supabase SSR authentication, and
  authenticated Supabase browser/server clients. Deploy the web app to Vercel.
- **Database:** Supabase Postgres migrations define two business workspaces, their category
  taxonomies, memberships, sources, leads/opportunities, schedules, jobs, and activity history.
  RLS isolates every workspace; privileged service-role access stays in the worker.
- **Collection:** A separate Node.js 22.13+ worker claims due jobs from Postgres and calls the
  documented `api-anything` library interface. Calls are read-only and capped at tier 1 (plain
  HTTP); blocked, rate-limited, or unsupported reads are recorded, not bypassed. Sources configure
  an installed API Anything site/operation and JSON argument template.
- **AI:** A server-only Gemini adapter classifies each returned public record against the selected
  workspace taxonomy, assigns a 0–100 relevance score with an explanation, and drafts outreach.
  AI text is untrusted and never auto-sent.
- **Operations:** A worker-owned scheduler enqueues due schedules; atomic Postgres RPCs claim
  schedules/jobs safely. Vercel serves only interactive web/API traffic.

## Delivery sequence and module gates

1. **Foundation and plan:** establish project conventions, environment template, dependency scripts,
   and this plan. Confirm external API Anything interfaces and constraints before integration.
2. **Data and access control:** write migrations, taxonomy seeds, membership model, and RLS.
   Gate: SQL schema/policy checks and documented manual workspace membership provisioning.
3. **Authentication and dashboard shell:** configure Supabase SSR auth, sign-in/sign-out, responsive
   navigation, and workspace selection. Gate: typecheck/build and authenticated-session checks.
4. **Lead management:** implement workspace-scoped opportunity listing, search/filter, notes/status
   updates, duplicate-safe CSV export, and activity history. Gate: unit tests for filtering/export
   and RLS verification instructions.
5. **Source configuration and scheduling:** create/edit/disable API Anything sources and schedules,
   and request a one-off research job. Gate: schema validation and RLS authorization tests.
6. **Research worker:** implement scheduler, atomic job claiming, documented API Anything reads,
   normalization/deduplication, and explicit job error recording. Gate: mocked worker tests for
   success, duplicates, pending/failure/rate/blocked results, and scheduling.
7. **AI processing and outreach:** add structured classification, score explanations, and
   personalized editable drafts. Gate: schema validation tests; no automatic sending.
8. **Operational readiness:** architecture/security notes, deployment and test guides, environment
   templates, and final verification. Gate: lint, unit tests, typecheck, and production build.

## Initial scope and safety boundaries

- Sources must use API Anything operations available to the worker; no arbitrary URL fetcher or
  unsupported scraping is introduced.
- Only public read operations are allowed. Browser tiers, write operations, logins, and credential
  capture are not enabled by the worker.
- InNeed Cloud and Translara data are separate workspaces, including memberships, categories,
  opportunities, jobs, and audit history.
- Seed exactly the five requested InNeed Cloud categories and six requested Translara categories.
- Workspace membership is granted by an administrator; ordinary sign-up does not grant access.
- AI output is a reviewable suggestion. Human users remain responsible for lead qualification and
  outreach.
- Deployment is documented and Vercel-ready; actual cloud provisioning/deployment requires the
  user's Supabase, Vercel, API-provider, and worker-host credentials.

## API Anything interface evidence

Reviewed the public repository README, `docs/REFERENCE.md`, `docs/SERVE.md`,
`docs/QUICKSTART.md`, `docs/INTEGRATIONS.md`, and `examples/mentions.mjs`. The documented code
interface is `import { call, shutdown } from "api-anything"`; the documented read invocation is
`call(site, operation, args, { maxTier: 1 })`. The HTTP alternative is `api-anything serve` with
bearer-authenticated `/v1/call/{site}/{op}`; the MCP alternatives expose `call_operation` and
related tools. The worker will use the code interface directly, never invent a private endpoint.
API Anything requires Node.js >=22.13. Its docs state that calls may return `blocked`, `rate`,
`pending`, and other explicit result classes; site terms and usage limits remain the operator's
responsibility.
