-- Repair workspace member lookup/authorization and add the guarded all-workspaces grant.

create or replace function public.add_workspace_member(
  p_workspace_id uuid,
  p_email text,
  p_role public.member_role
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if not exists (
    select 1
    from public.workspaces w
    where w.id = p_workspace_id
      and w.archived_at is null
  ) then
    raise exception 'Workspace not found' using errcode = 'P0002';
  end if;

  if (select auth.uid()) is null
    or not public.has_workspace_role(p_workspace_id, array['admin']::public.member_role[])
  then
    raise exception 'Workspace administrator access required' using errcode = '42501';
  end if;
  if p_role is null
    or p_role not in ('admin', 'analyst', 'viewer')
    or length(trim(coalesce(p_email, ''))) not between 3 and 320
  then
    raise exception 'Invalid member email or role' using errcode = '22023';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1;
  if v_user_id is null then
    raise exception 'No registered account matches that email address' using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = p_workspace_id
      and wm.user_id = v_user_id
  ) then
    return false;
  end if;

  insert into public.workspace_members (workspace_id, user_id, role, granted_by)
  values (p_workspace_id, v_user_id, p_role, (select auth.uid()));
  return true;
end;
$$;
revoke all on function public.add_workspace_member(uuid, text, public.member_role) from public, anon;
grant execute on function public.add_workspace_member(uuid, text, public.member_role) to authenticated;

create or replace function public.grant_workspace_member_all_workspaces(
  p_email text,
  p_role public.member_role
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_user_id uuid;
  v_workspace_count integer := 0;
  v_added integer := 0;
  v_skipped integer := 0;
  v_workspace record;
begin
  if v_actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_role is null
    or p_role not in ('admin', 'analyst', 'viewer')
    or length(trim(coalesce(p_email, ''))) not between 3 and 320
  then
    raise exception 'Invalid member email or role' using errcode = '22023';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1;
  if v_user_id is null then
    raise exception 'No registered account matches that email address' using errcode = 'P0002';
  end if;

  select count(*) into v_workspace_count
  from public.workspaces w
  where w.archived_at is null;
  if v_workspace_count = 0 then
    raise exception 'No active workspaces are available' using errcode = 'P0002';
  end if;

  -- Platform-wide access is limited to callers who are administrators in every active workspace.
  if exists (
    select 1
    from public.workspaces w
    where w.archived_at is null
      and not exists (
        select 1
        from public.workspace_members wm
        where wm.workspace_id = w.id
          and wm.user_id = v_actor_id
          and wm.role = 'admin'
      )
  ) then
    raise exception 'Administrator access to every active workspace is required'
      using errcode = '42501';
  end if;

  for v_workspace in
    select w.id
    from public.workspaces w
    where w.archived_at is null
    order by w.created_at, w.id
  loop
    if exists (
      select 1
      from public.workspace_members wm
      where wm.workspace_id = v_workspace.id
        and wm.user_id = v_user_id
    ) then
      v_skipped := v_skipped + 1;
    else
      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(v_workspace.id::text || ':workspace-members', 0)
      );
      insert into public.workspace_members (workspace_id, user_id, role, granted_by)
      values (v_workspace.id, v_user_id, p_role, v_actor_id)
      on conflict (workspace_id, user_id) do nothing;
      if found then
        v_added := v_added + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'added', v_added,
    'skipped', v_skipped,
    'workspace_count', v_workspace_count
  );
end;
$$;
revoke all on function public.grant_workspace_member_all_workspaces(text, public.member_role) from public, anon;
grant execute on function public.grant_workspace_member_all_workspaces(text, public.member_role) to authenticated;
