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

Vitest covers CSV escaping/formula neutralization, workspace and role input validation, source argument/provider validation, installed API Anything schema discovery and argument validation, normalized researcher/institution/funding/publication metadata, mocked NIH RePORTER/Europe PMC/ClinicalTrials.gov/Crossref/Grants.gov responses, OpenAI pacing/retry/query planning/classification, IPv4-first worker DNS behavior, worker normalization, duplicate records, partial progress, disabled/archived workspaces, AI failure, and explicit `blocked`/`rate`/`pending` handling. Provider and OpenAI unit tests use mocked HTTP responses; live provider checks require configured cre   dentials and are separate.

The current automated suite is primarily domain/provider/worker focused. Session-refresh, browser navigation, asset/theme rendering, and workspace-title behavior require targeted browser checks until equivalent automated coverage is added.

## Database checks

With Supabase CLI and a local Supabase stack:

```sh
npx supabase start
npx supabase db reset
npx supabase test db
```

`supabase/tests/security.test.sql` checks that key tables have RLS, both tenants/taxonomies exist, the browser cannot claim jobs or edit AI/raw fields, and only the service role can execute worker claim and research-upsert RPCs. `supabase/tests/workspace_management.test.sql` verifies workspace lifecycle RPC grants, direct membership-write restrictions, archival controls, and preservation of the seeded workspaces.

Seeded-workspace assertions remain useful for migration/backward-compatibility verification, but they must not be treated as an application-wide restriction: workspace management and RLS tests should also cover additional dynamically created workspaces.

## Manual session, navigation, branding, and theme checks

In an authenticated browser:

1. Reload the application and confirm the persisted session is restored.
2. Leave the access token to expire naturally or shorten Supabase Auth TTL for a staging test; confirm a subsequent API request succeeds after built-in refresh without an unnecessary sign-out or login loop.
3. Trigger concurrent API actions and confirm they do not produce application-initiated duplicate refresh sequences or session races.
4. Sign out explicitly and confirm `/login` is shown. Remove/expire both valid session tokens or invalidate the account/session in Supabase and confirm invalid sessions are handled gracefully.
5. Exercise sidebar links, including Activity Log and Sources & schedules, and confirm route content renders without a manual refresh.
6. Create/select an additional workspace and confirm the workspace picker and browser tab title track it dynamically.
7. Confirm the login and application shell use `single_desk.svg`, the favicon uses `single-desk-fav.png`, and no old text/S login logo remains.
8. Switch among Light, Dark, and System modes. Verify active/selected controls, hover/focus states, research/search cards, inputs/placeholders, match-score badges, borders, and nested elements are readable in Dark mode and unchanged in Light mode.

Auth refresh failures should be distinguished from ordinary transient network/provider failures. Only invalid or absent sessions should route to login.

## Manual tenant isolation check

Use two test Auth users and give each membership in only one workspace. In separate browser sessions verify:

1. Give User A membership in one workspace and User B in another (seeded or dynamically created); verify neither can read the other's workspace.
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
