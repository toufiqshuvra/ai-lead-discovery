begin;
select plan(21);

select has_column('public', 'workspaces', 'archived_at', 'workspaces use soft archival');
select has_column('public', 'workspaces', 'ai_classification_criteria', 'AI criteria are workspace-specific');
select has_function('public', 'create_workspace', array['text', 'text'], 'workspace creation has an atomic bootstrap function');
select has_function('public', 'archive_workspace', array['uuid'], 'workspace archive has a guarded function');
select has_function('public', 'list_workspace_members', array['uuid'], 'member listing is mediated by an admin function');
select has_function('public', 'add_workspace_member', array['uuid', 'text', 'member_role'], 'member addition is mediated by a role-checked function');
select has_function('public', 'set_workspace_member_role', array['uuid', 'uuid', 'member_role'], 'member role changes are mediated by a role-checked function');
select has_function('public', 'remove_workspace_member', array['uuid', 'uuid'], 'member removal is mediated by a role-checked function');
select has_function('public', 'grant_workspace_member_all_workspaces', array['text', 'member_role'], 'all-workspaces member grants are mediated by a platform-wide admin function');
select ok(has_function_privilege('authenticated', 'public.create_workspace(text,text)', 'EXECUTE'), 'signed-in users may create their own workspace');
select ok(not has_function_privilege('anon', 'public.create_workspace(text,text)', 'EXECUTE'), 'anonymous users cannot create workspaces');
select ok(has_function_privilege('authenticated', 'public.archive_workspace(uuid)', 'EXECUTE'), 'authenticated callers reach the admin-checked archive function');
select ok(has_function_privilege('authenticated', 'public.add_workspace_member(uuid,text,public.member_role)', 'EXECUTE'), 'authenticated callers reach the admin-checked membership function');
select ok(not has_function_privilege('anon', 'public.add_workspace_member(uuid,text,public.member_role)', 'EXECUTE'), 'anonymous users cannot assign workspace roles');
select ok(not has_table_privilege('authenticated', 'public.workspace_members', 'INSERT'), 'browser clients cannot directly create memberships');
select ok(not has_table_privilege('authenticated', 'public.workspace_members', 'UPDATE'), 'browser clients cannot directly change membership roles');
select ok(not has_table_privilege('authenticated', 'public.workspace_members', 'DELETE'), 'browser clients cannot directly remove memberships');
select ok(has_function_privilege('authenticated', 'public.grant_workspace_member_all_workspaces(text,public.member_role)', 'EXECUTE'), 'authenticated callers reach the guarded all-workspaces function');
select ok(not has_function_privilege('anon', 'public.grant_workspace_member_all_workspaces(text,public.member_role)', 'EXECUTE'), 'anonymous users cannot grant workspace access across tenants');
select ok(not has_column_privilege('authenticated', 'public.workspaces', 'archived_at', 'UPDATE'), 'browser clients cannot bypass the archive function');
select is((select count(*)::integer from public.workspaces where slug in ('inneed-cloud', 'translara')), 2, 'existing business workspaces remain intact');

select * from finish();
rollback;
