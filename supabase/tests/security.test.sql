begin;
select plan(45);

select has_table('public', 'workspaces', 'workspace table exists');
select has_table('public', 'workspace_members', 'membership table exists');
select has_table('public', 'opportunities', 'opportunity table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.workspaces'::regclass), 'workspaces enforce RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.sources'::regclass), 'sources enforce RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.opportunities'::regclass), 'opportunities enforce RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.lead_notes'::regclass), 'notes enforce RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.schedules'::regclass), 'schedules enforce RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.research_jobs'::regclass), 'jobs enforce RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.activity_logs'::regclass), 'activity logs enforce RLS');
select has_column('public', 'sources', 'provider', 'sources identify their research provider');
select has_column('public', 'opportunities', 'research_metadata', 'normalized research fields are persisted');
select has_column('public', 'research_jobs', 'max_attempts', 'jobs track a retry limit');
select has_column('public', 'research_jobs', 'search_query', 'jobs can store bounded natural-language queries');
select has_column('public', 'research_jobs', 'search_plan', 'jobs retain their validated source plan');
select has_column('public', 'opportunities', 'record_type', 'research records distinguish leads from articles');
select has_column('public', 'opportunities', 'ai_summary', 'research records store AI summaries');
select is((select count(*)::integer from public.workspaces), 2, 'both separate business workspaces are seeded');
select is((select count(*)::integer from public.categories), 11, 'all required workspace taxonomy categories are seeded');
select is(
  (select array_agg(c.name order by c.name) from public.categories c join public.workspaces w on w.id = c.workspace_id where w.slug = 'inneed-cloud'),
  array['Amazon EKS and Kubernetes','AWS migration','DevOps and cloud optimization','Infrastructure modernization','Managed cloud services']::text[],
  'InNeed Cloud has its required opportunity categories'
);
select is(
  (select array_agg(c.name order by c.name) from public.categories c join public.workspaces w on w.id = c.workspace_id where w.slug = 'translara'),
  array['Academic research','Digital health interventions','Research data management','Research grant opportunities','Research translation','University and institutional collaborations']::text[],
  'Translara has its required opportunity categories'
);
select ok(not has_function_privilege('authenticated', 'public.claim_research_jobs(integer)', 'EXECUTE'), 'browser role cannot claim worker jobs');
select ok(not has_function_privilege('anon', 'public.claim_research_jobs(integer)', 'EXECUTE'), 'anonymous role cannot claim worker jobs');
select ok(has_function_privilege('service_role', 'public.claim_research_jobs(integer)', 'EXECUTE'), 'worker service role can claim jobs');
select ok(not has_function_privilege('authenticated', 'public.enqueue_due_schedules(integer)', 'EXECUTE'), 'browser role cannot enqueue schedules');
select ok(not has_column_privilege('authenticated', 'public.opportunities', 'ai_relevance_score', 'UPDATE'), 'browser cannot edit AI score');
select ok(not has_column_privilege('authenticated', 'public.opportunities', 'raw_record', 'UPDATE'), 'browser cannot edit worker raw data');
select ok(has_column_privilege('authenticated', 'public.opportunities', 'status', 'UPDATE'), 'authenticated client can update status subject to RLS');
select ok(not has_table_privilege('authenticated', 'public.opportunities', 'INSERT'), 'browser cannot inject worker opportunities');
select ok(not has_table_privilege('authenticated', 'public.research_jobs', 'INSERT'), 'browser cannot write worker-owned job fields');
select ok(has_function_privilege('authenticated', 'public.request_research_job(uuid,uuid,text)', 'EXECUTE'), 'authenticated client can request a role-checked research job');
select ok(not has_function_privilege('anon', 'public.request_research_job(uuid,uuid,text)', 'EXECUTE'), 'anonymous users cannot queue research jobs');
select throws_ok(
  $$ select * from public.request_research_job((select id from public.workspaces where slug = 'translara'), null, 'digital health research') $$,
  '42501',
  'Analyst access to this workspace is required',
  'job RPC rejects callers without workspace membership'
);
insert into auth.users(id, aud, role, email)
values ('60000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'queue-analyst@example.test');
insert into public.workspace_members(workspace_id, user_id, role)
select id, '60000000-0000-4000-8000-000000000001', 'analyst'
from public.workspaces where slug = 'translara';
set local request.jwt.claim.sub = '60000000-0000-4000-8000-000000000001';
set local role authenticated;
select lives_ok(
  $$ select * from public.request_research_job(
    (select id from public.workspaces where slug = 'translara'),
    null,
    'digital health research query'
  ) $$,
  'workspace analyst can enqueue a natural-language job'
);
reset role;
select is(
  (select count(*)::integer from public.research_jobs where search_query = 'digital health research query'),
  1,
  'authorized query job is persisted in its workspace'
);
select ok(has_function_privilege('service_role', 'public.save_research_opportunity(jsonb,text)', 'EXECUTE'), 'worker can save opportunities through the deduplication RPC');
select ok(not has_function_privilege('authenticated', 'public.save_research_opportunity(jsonb,text)', 'EXECUTE'), 'browser cannot invoke the privileged research upsert');
select ok(has_function_privilege('authenticated', 'public.retry_research_job(uuid)', 'EXECUTE'), 'authenticated client can request a role-checked failed-job retry');
select ok(not has_function_privilege('anon', 'public.retry_research_job(uuid)', 'EXECUTE'), 'anonymous role cannot retry research jobs');

select ok(public.save_research_opportunity(
  jsonb_build_object(
    'workspace_id', (select id from public.workspaces where slug = 'translara'),
    'external_id', 'crossref-test-1',
    'title', 'University research record',
    'url', 'https://example.edu/publications/record-1',
    'ai_summary', 'A university research project.',
    'record_type', 'lead',
    'status', 'new',
    'outreach_draft', 'AI-generated draft',
    'raw_record', jsonb_build_object('doi', '10.1000/test-1'),
    'research_metadata', jsonb_build_object('institution', 'Example University')
  ),
  'url:example.edu/publications/record-1'
), 'first result is inserted');
select is((select ai_summary from public.opportunities where url = 'https://example.edu/publications/record-1'), 'A university research project.', 'AI summaries are persisted');
select is((select record_type from public.opportunities where url = 'https://example.edu/publications/record-1'), 'lead', 'research record type is persisted');
update public.opportunities
set status = 'qualified', outreach_draft = 'Manually edited outreach'
where url = 'https://example.edu/publications/record-1';
select is(public.save_research_opportunity(
  jsonb_build_object(
    'workspace_id', (select id from public.workspaces where slug = 'translara'),
    'external_id', 'crossref-test-duplicate',
    'title', 'University research record (updated)',
    'url', 'https://example.edu/publications/record-1?utm_source=repeat',
    'status', 'new',
    'outreach_draft', 'Replacement AI draft'
  ),
  'url:example.edu/publications/record-1'
), false, 'repeat research is treated as an existing opportunity');
select is((select status::text from public.opportunities where url = 'https://example.edu/publications/record-1'), 'qualified', 'repeat research preserves the pipeline status');
select is((select outreach_draft from public.opportunities where url = 'https://example.edu/publications/record-1'), 'Manually edited outreach', 'repeat research preserves manually edited outreach');

select * from finish();
rollback;
