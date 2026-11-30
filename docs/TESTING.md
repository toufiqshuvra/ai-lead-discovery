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

Vitest covers CSV escaping/formula neutralization, deduplication, source argument validation, worker normalization, mocked success, duplicate records, disabled sources, AI failure, and explicit `blocked`/`rate`/`pending`/failure handling. The worker mock asserts the `maxTier: 1` call and does not make network calls.

## Database checks

With Supabase CLI and a local Supabase stack:

```sh
npx supabase start
npx supabase db reset
npx supabase test db
```

`supabase/tests/security.test.sql` checks that key tables have RLS, both tenants/taxonomies exist, the browser cannot claim jobs or edit AI/raw fields, and only the service role can execute worker claim RPCs.

## Manual tenant isolation check

Use two test Auth users and give each membership in only one workspace. In separate browser sessions verify:

1. User A can see InNeed Cloud but not Translara; User B can see Translara but not InNeed Cloud.
2. Opening a lead ID from the other workspace through the lead status, note, outreach, and export routes reveals no record and cannot change it.
3. A viewer can read but cannot add notes, change status, edit drafts, configure sources, or queue jobs.
4. An analyst can change status/add notes/configure a source; the activity timeline records changes. Analysts cannot modify the AI score or `raw_record`.
5. A newly created Auth account with no `workspace_members` row sees the access-required state and no business records.

Run these checks against a non-production project. RLS policies are defense in depth; do not test with the service-role key as the browser client.

## API Anything verification

The worker tests mock the library call. In a staging worker environment, configure a permitted installed site/operation, inspect its terms, then run `npm run worker:once` with a test source. Confirm:

- The call is read-only and tier 1; no browser tier or write-enabled server is configured.
- A `blocked`, `rate`, or `pending` response appears as the matching job status and is not bypassed/retried.
- Re-running identical records does not create duplicate leads.
- The worker logs contain job identifiers and counts, not service keys or full raw content.
