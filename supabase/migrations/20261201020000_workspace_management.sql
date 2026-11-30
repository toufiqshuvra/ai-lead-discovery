-- Workspace administration with creator bootstrap, scoped roles, and soft archival.

alter table public.workspaces
  add column ai_classification_criteria text not null default '',
  add column archived_at timestamptz,
  add constraint workspaces_name_length check (length(trim(name)) between 2 and 100),
  add constraint workspaces_description_length check (length(description) <= 2000),
  add constraint workspaces_ai_criteria_length check (length(ai_classification_criteria) <= 20000);

create or replace function public.is_workspace_active(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspaces w
    where w.id = target_workspace and w.archived_at is null
  );
$$;
revoke all on function public.is_workspace_active(uuid) from public, anon;
grant execute on function public.is_workspace_active(uuid) to authenticated;

drop policy "members read own workspaces" on public.workspaces;
create policy "workspace members read active workspaces" on public.workspaces
for select to authenticated
using (archived_at is null and public.has_workspace_role(id));

create policy "admins update active workspaces" on public.workspaces
for update to authenticated
using (archived_at is null and public.has_workspace_role(id, array['admin']::public.member_role[]))
with check (public.has_workspace_role(id, array['admin']::public.member_role[]));

revoke insert, update, delete on public.workspaces from anon, authenticated;
grant update (name, description, ai_classification_criteria)
  on public.workspaces to authenticated;

create or replace function public.archive_workspace(p_workspace_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or not public.has_workspace_role(p_workspace_id, array['admin']::public.member_role[])
  then
    raise exception 'Workspace administrator access required' using errcode = '42501';
  end if;

  update public.workspaces
  set archived_at = now()
  where id = p_workspace_id and archived_at is null;
  if found then
    update public.sources set enabled = false where workspace_id = p_workspace_id;
    update public.schedules set enabled = false where workspace_id = p_workspace_id;
    update public.research_jobs
    set status = 'blocked', result_class = 'workspace_archived',
        result_reason = 'Workspace was archived.', finished_at = now()
    where workspace_id = p_workspace_id and status in ('queued', 'running', 'pending');
  end if;
  return found;
end;
$$;
revoke all on function public.archive_workspace(uuid) from public, anon;
grant execute on function public.archive_workspace(uuid) to authenticated;

-- Membership changes are performed through role-checked functions, not direct table writes.
revoke insert, update, delete on public.workspace_members from anon, authenticated;
grant select on public.workspace_members to authenticated;

create or replace function public.create_workspace(p_name text, p_description text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_name text := trim(coalesce(p_name, ''));
  v_workspace public.workspaces%rowtype;
  v_slug text;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if length(v_name) not between 2 and 100 then
    raise exception 'Workspace name must be between 2 and 100 characters' using errcode = '22023';
  end if;
  if length(coalesce(p_description, '')) > 2000 then
    raise exception 'Workspace description must be 2000 characters or fewer' using errcode = '22023';
  end if;

  v_slug := coalesce(
    nullif(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), ''),
    'workspace'
  ) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);

  insert into public.workspaces (slug, name, description)
  values (v_slug, v_name, coalesce(p_description, ''))
  returning * into v_workspace;

  insert into public.workspace_members (workspace_id, user_id, role, granted_by)
  values (v_workspace.id, v_user_id, 'admin', v_user_id);

  return jsonb_build_object(
    'id', v_workspace.id,
    'slug', v_workspace.slug,
    'name', v_workspace.name,
    'description', v_workspace.description
  );
end;
$$;
revoke all on function public.create_workspace(text, text) from public, anon;
grant execute on function public.create_workspace(text, text) to authenticated;

create or replace function public.list_workspace_members(p_workspace_id uuid)
returns table(user_id uuid, email text, role public.member_role, joined_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or not public.has_workspace_role(p_workspace_id, array['admin']::public.member_role[])
    or not public.is_workspace_active(p_workspace_id)
  then
    raise exception 'Workspace administrator access required' using errcode = '42501';
  end if;

  return query
  select wm.user_id, u.email::text, wm.role, wm.created_at
  from public.workspace_members wm
  join auth.users u on u.id = wm.user_id
  where wm.workspace_id = p_workspace_id
  order by case wm.role when 'admin' then 1 when 'analyst' then 2 else 3 end, lower(u.email);
end;
$$;
revoke all on function public.list_workspace_members(uuid) from public, anon;
grant execute on function public.list_workspace_members(uuid) to authenticated;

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
  if (select auth.uid()) is null
    or not public.has_workspace_role(p_workspace_id, array['admin']::public.member_role[])
    or not public.is_workspace_active(p_workspace_id)
  then
    raise exception 'Workspace administrator access required' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'analyst', 'viewer')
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

  insert into public.workspace_members (workspace_id, user_id, role, granted_by)
  values (p_workspace_id, v_user_id, p_role, (select auth.uid()));
  return true;
end;
$$;
revoke all on function public.add_workspace_member(uuid, text, public.member_role) from public, anon;
grant execute on function public.add_workspace_member(uuid, text, public.member_role) to authenticated;

create or replace function public.set_workspace_member_role(
  p_workspace_id uuid,
  p_user_id uuid,
  p_role public.member_role
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or not public.has_workspace_role(p_workspace_id, array['admin']::public.member_role[])
    or not public.is_workspace_active(p_workspace_id)
  then
    raise exception 'Workspace administrator access required' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'analyst', 'viewer') then
    raise exception 'Invalid workspace role' using errcode = '22023';
  end if;
  update public.workspace_members
  set role = p_role, granted_by = (select auth.uid())
  where workspace_id = p_workspace_id and user_id = p_user_id;
  return found;
end;
$$;
revoke all on function public.set_workspace_member_role(uuid, uuid, public.member_role) from public, anon;
grant execute on function public.set_workspace_member_role(uuid, uuid, public.member_role) to authenticated;

create or replace function public.remove_workspace_member(p_workspace_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or not public.has_workspace_role(p_workspace_id, array['admin']::public.member_role[])
    or not public.is_workspace_active(p_workspace_id)
  then
    raise exception 'Workspace administrator access required' using errcode = '42501';
  end if;
  delete from public.workspace_members
  where workspace_id = p_workspace_id and user_id = p_user_id;
  return found;
end;
$$;
revoke all on function public.remove_workspace_member(uuid, uuid) from public, anon;
grant execute on function public.remove_workspace_member(uuid, uuid) to authenticated;

create or replace function public.guard_last_workspace_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid := old.workspace_id;
  v_remaining_admins integer;
begin
  if old.role = 'admin' and (
    tg_op = 'DELETE' or new.role is distinct from 'admin'
  ) then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_workspace_id::text || ':workspace-admins', 0)
    );
    select count(*) into v_remaining_admins
    from public.workspace_members wm
    where wm.workspace_id = v_workspace_id
      and wm.role = 'admin'
      and wm.user_id <> old.user_id;
    if v_remaining_admins = 0 then
      raise exception 'A workspace must retain at least one administrator' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
create trigger workspace_members_keep_admin
before update of role or delete on public.workspace_members
for each row execute function public.guard_last_workspace_admin();
revoke all on function public.guard_last_workspace_admin() from public, anon, authenticated;

create or replace function public.require_active_workspace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_workspace_active(new.workspace_id) then
    raise exception 'Workspace is archived' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger opportunities_require_active_workspace
before insert on public.opportunities
for each row execute function public.require_active_workspace();
create trigger research_jobs_require_active_workspace
before insert on public.research_jobs
for each row execute function public.require_active_workspace();
revoke all on function public.require_active_workspace() from public, anon, authenticated;

-- Workspace-scoped records remain readable only while a workspace is active.
create policy "workspace records require active workspace" on public.workspace_members
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "categories require active workspace" on public.categories
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "sources require active workspace" on public.sources
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "opportunities require active workspace" on public.opportunities
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "notes require active workspace" on public.lead_notes
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "schedules require active workspace" on public.schedules
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "jobs require active workspace" on public.research_jobs
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));
create policy "activity requires active workspace" on public.activity_logs
as restrictive for all to authenticated
using (public.is_workspace_active(workspace_id))
with check (public.is_workspace_active(workspace_id));

-- Taxonomy can be edited but not moved across workspaces or physically deleted.
revoke update, delete on public.categories from anon, authenticated;
grant update (name, description, keywords, active) on public.categories to authenticated;
