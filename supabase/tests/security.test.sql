begin;
select plan(22);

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

select * from finish();
rollback;
