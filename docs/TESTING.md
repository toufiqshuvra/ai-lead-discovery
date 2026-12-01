# Test and security verification

## Automated checks

Run from the repository root with Node.js 22.13+:

```sh
npm ci
npm run typecheck
npm test
npm run lint
npm run build
```

Vitest covers CSV escaping/formula neutralization, workspace and role input validation, source argument/provider validation, installed API Anything schema discovery and argument validation, normalized researcher/institution/funding/publication metadata, mocked NIH RePORTER/Europe PMC/ClinicalTrials.gov/Crossref/Grants.gov responses, OpenAI pacing/retry/query planning/classification, IPv4-first worker DNS behavior, worker normalization, duplicate records, partial progress, disabled/archived workspaces, AI failure, and explicit `blocked`/`rate`/`pending` handling. Provider and OpenAI unit tests use mocked HTTP responses; live provider checks require configured credentials and are separate.

## Database checks

With Supabase CLI and a local Supabase stack:

```sh
npx supabase start
npx supabase db reset
npx supabase test db
```

`supabase/tests/security.test.sql` checks that key tables have RLS, both tenants/taxonomies exist, the browser cannot claim jobs or edit AI/raw fields, and only the service role can execute worker claim and research-upsert RPCs. `supabase/tests/workspace_management.test.sql` verifies workspace lifecycle RPC grants, direct membership-write restrictions, archival controls, and preservation of the seeded workspaces.

## Manual tenant isolation check

Use two test Auth users and give each membership in only one workspace. In separate browser sessions verify:

1. User A can see InNeed Cloud but not Translara; User B can see Translara but not InNeed Cloud.
2. Opening a lead ID from the other workspace through the lead status, note, outreach, and export routes reveals no record and cannot change it.
3. A viewer can read but cannot add notes, change status, edit drafts, configure sources, or queue jobs.
4. An analyst can change status/add notes/configure a source; the activity timeline records changes. Analysts cannot modify the AI score or `raw_record`.
5. A newly created Auth account with no `workspace_members` row sees the access-required state and no business records.
6. A signed-in user creates a workspace and is its initial admin; an analyst/viewer cannot edit or archive it or change membership roles.
7. An admin adds a registered user, changes roles, and removes members. The last admin cannot be demoted or removed.
8. Archiving a workspace hides its rows from authenticated clients, disables collection, blocks pending jobs, and retains underlying records.

Run these checks against a non-production project. RLS policies are defense in depth; do not test with the service-role key as the browser client.

## API Anything verification

The worker tests mock the library call. In a staging worker environment, configure a permitted installed site/operation, inspect its terms, then run `npm run worker:once` with a test source. Confirm:

- The call is read-only and tier 1; no browser tier or write-enabled server is configured.
- A `blocked`, `rate`, or `pending` response appears as the matching job status and is not bypassed/retried.
- Re-running identical records does not create duplicate leads.
- The worker logs contain job identifiers and counts, not service keys or full raw content.
- A failed job with an enabled source can be retried by an analyst while its attempt budget remains; stale running claims are recovered by the next worker poll.


### Multi-provider AI configuration

Use `.env.worker.example` as the configuration reference. Groq is primary, Gemini is the optional fallback, and OpenAI requires `AI_ALLOW_PAID_PROVIDERS=true` plus explicit selection. Provider names, models, and keys are independent. Configure model identifiers supported by your account. Never copy keys into documentation or Vercel. Rate limits trigger provider cooldown (honoring Retry-After; one hour when no reset hint is available), while invalid credentials disable the provider until restart. Unclaimed jobs remain queued while all providers are unavailable. An in-flight failed job retains the existing failure/rate-limited status and must be retried through the existing job workflow; automatic database requeue is not introduced. Existing deduplication remains unchanged. Review each enabled provider’s data handling and quota/billing terms before use; the OpenAI opt-in does not enforce billing settings on Groq or Gemini. Run `npm test -- --run` and `npm run worker:once` on the full repository after configuring private credentials.
