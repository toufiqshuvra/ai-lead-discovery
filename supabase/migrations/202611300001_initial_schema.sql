-- Signal Desk: multi-tenant lead research database.
-- Run with `supabase db push` against a newly-created Supabase project.
create extension if not exists pgcrypto;

create type public.member_role as enum ('admin', 'analyst', 'viewer');
create type public.lead_status as enum ('new', 'qualified', 'contacted', 'in_progress', 'won', 'lost', 'archived');
create type public.job_status as enum ('queued', 'running', 'completed', 'failed', 'blocked', 'rate_limited', 'pending');

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'viewer',
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  description text not null default '',
  keywords text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, name),
  unique (workspace_id, id)
);

create table public.sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  site text not null,
  operation text not null,
  arguments jsonb not null default '{}'::jsonb,
  category_id uuid,
  enabled boolean not null default true,
  terms_url text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, category_id) references public.categories(workspace_id, id) on delete set null (category_id)
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_id uuid,
  external_id text not null,
  title text not null,
  company text,
  description text not null default '',
  url text,
  published_at timestamptz,
  category_id uuid,
  ai_relevance_score smallint check (ai_relevance_score between 0 and 100),
  ai_classification text,
  ai_explanation text,
  outreach_draft text,
  status public.lead_status not null default 'new',
  raw_record jsonb not null default '{}'::jsonb,
  discovered_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, source_id) references public.sources(workspace_id, id) on delete set null (source_id),
  foreign key (workspace_id, category_id) references public.categories(workspace_id, id) on delete set null (category_id),
  unique (workspace_id, source_id, external_id)
);
create index opportunities_workspace_status_idx on public.opportunities(workspace_id, status, discovered_at desc);
create index opportunities_workspace_score_idx on public.opportunities(workspace_id, ai_relevance_score desc nulls last);
create index opportunities_search_idx on public.opportunities using gin (
  to_tsvector('english', coalesce(title, '') || ' ' || coalesce(company, '') || ' ' || coalesce(description, ''))
);

create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  opportunity_id uuid not null,
  author_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (length(trim(body)) between 1 and 10000),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, opportunity_id) references public.opportunities(workspace_id, id) on delete cascade
);
create index lead_notes_opportunity_idx on public.lead_notes(opportunity_id, created_at desc);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_id uuid not null,
  name text not null,
  interval_minutes integer not null check (interval_minutes between 15 and 525600),
  next_run_at timestamptz not null,
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, source_id) references public.sources(workspace_id, id) on delete cascade
);
create index schedules_due_idx on public.schedules(next_run_at) where enabled;

create table public.research_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_id uuid not null,
  schedule_id uuid references public.schedules(id) on delete set null,
  requested_by uuid references auth.users(id) on delete set null,
  status public.job_status not null default 'queued',
  attempts integer not null default 0,
  result_class text,
  result_tier integer,
  result_ms integer,
  result_reason text,
  records_found integer not null default 0,
  records_added integer not null default 0,
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, source_id) references public.sources(workspace_id, id) on delete restrict
);
create index research_jobs_queue_idx on public.research_jobs(created_at) where status = 'queued';

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_workspace_time_idx on public.activity_logs(workspace_id, created_at desc);

-- Seed workspace rows only; user membership is always granted by an administrator.
insert into public.workspaces (slug, name, description) values
  ('inneed-cloud', 'InNeed Cloud', 'Cloud, IT infrastructure, and digital transformation opportunities.'),
  ('translara', 'Translara', 'Academic research, research translation, digital health, and institutional collaboration opportunities.')
on conflict (slug) do nothing;

insert into public.categories (workspace_id, name, description, keywords)
select w.id, seed.name, seed.description, seed.keywords
from public.workspaces w
cross join (values
  ('inneed-cloud', 'AWS migration', 'Projects to migrate workloads, applications, or infrastructure to AWS.', array['AWS migration','Amazon Web Services','cloud migration','AWS']),
  ('inneed-cloud', 'Amazon EKS and Kubernetes', 'Amazon EKS, Kubernetes platform engineering, and container orchestration opportunities.', array['Amazon EKS','EKS','Kubernetes','container orchestration']),
  ('inneed-cloud', 'Managed cloud services', 'Managed cloud operations, support, reliability, and platform services.', array['managed cloud','managed services','cloud operations','cloud support']),
  ('inneed-cloud', 'Infrastructure modernization', 'Modernization of legacy infrastructure, platforms, and cloud environments.', array['infrastructure modernization','legacy modernization','platform modernization']),
  ('inneed-cloud', 'DevOps and cloud optimization', 'DevOps enablement, cloud cost optimization, and operational efficiency projects.', array['DevOps','cloud optimization','FinOps','cloud cost']),
  ('translara', 'Academic research', 'Academic research programs, projects, and institutional research needs.', array['academic research','research project','university research']),
  ('translara', 'Research translation', 'Translation and knowledge mobilization of research findings for wider audiences.', array['research translation','knowledge translation','knowledge mobilization']),
  ('translara', 'Digital health interventions', 'Digital health, eHealth, and technology-enabled health interventions.', array['digital health','eHealth','mHealth','health intervention']),
  ('translara', 'Research data management', 'Research data stewardship, governance, sharing, and management needs.', array['research data management','research data','data stewardship','data governance']),
  ('translara', 'Research grant opportunities', 'Research funding calls, grants, and funding partnerships.', array['research grant','research funding','grant opportunity','funding call']),
  ('translara', 'University and institutional collaborations', 'Research and program collaborations with universities and institutions.', array['university collaboration','institutional partnership','academic partnership'])
) as seed(slug, name, description, keywords)
where w.slug = seed.slug
on conflict (workspace_id, name) do nothing;

-- This SECURITY DEFINER helper avoids recursive RLS evaluation on workspace_members.
create or replace function public.has_workspace_role(target_workspace uuid, allowed public.member_role[] default array['viewer','analyst','admin']::public.member_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = target_workspace
      and wm.user_id = (select auth.uid())
      and wm.role = any(allowed)
  );
$$;
revoke all on function public.has_workspace_role(uuid, public.member_role[]) from public;
grant execute on function public.has_workspace_role(uuid, public.member_role[]) to authenticated;

create or replace function public.log_opportunity_status_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    insert into public.activity_logs(workspace_id, opportunity_id, actor_id, event_type, details)
    values (new.workspace_id, new.id, (select auth.uid()), 'status_changed',
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.outreach_draft is distinct from old.outreach_draft then
    insert into public.activity_logs(workspace_id, opportunity_id, actor_id, event_type, details)
    values (new.workspace_id, new.id, (select auth.uid()), 'outreach_draft_edited',
      jsonb_build_object('review_required', true));
  end if;
  new.updated_at = now();
  return new;
end;
$$;
create trigger opportunity_status_activity
before update of status, outreach_draft on public.opportunities
for each row execute function public.log_opportunity_status_change();

create or replace function public.log_opportunity_discovered()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.activity_logs(workspace_id, opportunity_id, actor_id, event_type, details)
  values (new.workspace_id, new.id, null, 'opportunity_discovered',
    jsonb_build_object('source_id', new.source_id, 'title', new.title));
  return new;
end;
$$;
create trigger opportunity_discovery_activity after insert on public.opportunities
for each row execute function public.log_opportunity_discovered();

create or replace function public.log_note_created()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.activity_logs(workspace_id, opportunity_id, actor_id, event_type, details)
  values (new.workspace_id, new.opportunity_id, new.author_id, 'note_added',
    jsonb_build_object('note_id', new.id));
  return new;
end;
$$;
create trigger lead_note_activity after insert on public.lead_notes
for each row execute function public.log_note_created();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end; $$;
create trigger sources_touch_updated_at before update on public.sources
for each row execute function public.touch_updated_at();
create trigger schedules_touch_updated_at before update on public.schedules
for each row execute function public.touch_updated_at();

-- Atomic worker claim functions. Only the worker's service role can execute these.
create or replace function public.enqueue_due_schedules(p_limit integer default 10)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare due record; enqueued integer := 0;
begin
  for due in
    select s.id, s.workspace_id, s.source_id, s.interval_minutes
    from public.schedules s
    join public.sources src on src.id = s.source_id and src.enabled
    where s.enabled and s.next_run_at <= now()
    order by s.next_run_at
    for update of s skip locked
    limit greatest(1, least(p_limit, 100))
  loop
    insert into public.research_jobs(workspace_id, source_id, schedule_id)
    values (due.workspace_id, due.source_id, due.id);
    update public.schedules
      set next_run_at = greatest(next_run_at + make_interval(mins => due.interval_minutes), now() + interval '1 minute')
      where id = due.id;
    enqueued := enqueued + 1;
  end loop;
  return enqueued;
end;
$$;

create or replace function public.claim_research_jobs(p_limit integer default 5)
returns setof public.research_jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with selected as (
    select j.id
    from public.research_jobs j
    where j.status = 'queued'
    order by j.created_at
    for update skip locked
    limit greatest(1, least(p_limit, 50))
  )
  update public.research_jobs j
    set status = 'running', attempts = j.attempts + 1, started_at = now(), error_message = null
    from selected
    where j.id = selected.id
  returning j.*;
end;
$$;
revoke all on function public.enqueue_due_schedules(integer) from public, anon, authenticated;
revoke all on function public.claim_research_jobs(integer) from public, anon, authenticated;
grant execute on function public.enqueue_due_schedules(integer) to service_role;
grant execute on function public.claim_research_jobs(integer) to service_role;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.categories enable row level security;
alter table public.sources enable row level security;
alter table public.opportunities enable row level security;
alter table public.lead_notes enable row level security;
alter table public.schedules enable row level security;
alter table public.research_jobs enable row level security;
alter table public.activity_logs enable row level security;

create policy "members read own workspaces" on public.workspaces
for select to authenticated using (public.has_workspace_role(id));
create policy "members read own memberships" on public.workspace_members
for select to authenticated using (user_id = (select auth.uid()) or public.has_workspace_role(workspace_id, array['admin']::public.member_role[]));
create policy "members read categories" on public.categories
for select to authenticated using (public.has_workspace_role(workspace_id));
create policy "admins manage categories" on public.categories
for all to authenticated using (public.has_workspace_role(workspace_id, array['admin']::public.member_role[]))
with check (public.has_workspace_role(workspace_id, array['admin']::public.member_role[]));

create policy "members read sources" on public.sources
for select to authenticated using (public.has_workspace_role(workspace_id));
create policy "analysts create sources" on public.sources
for insert to authenticated with check (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]));
create policy "analysts enable or pause sources" on public.sources
for update to authenticated using (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]))
with check (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]));

create policy "members read opportunities" on public.opportunities
for select to authenticated using (public.has_workspace_role(workspace_id));
create policy "analysts update opportunities" on public.opportunities
for update to authenticated using (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]))
with check (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]));
-- Restrict browser update privileges to status only. AI results and raw records remain worker-owned.
revoke update on public.opportunities from anon, authenticated;
grant update (status, outreach_draft) on public.opportunities to authenticated;

create policy "members read lead notes" on public.lead_notes
for select to authenticated using (public.has_workspace_role(workspace_id));
create policy "members add lead notes" on public.lead_notes
for insert to authenticated with check (
  author_id = (select auth.uid()) and public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[])
);
create policy "members read schedules" on public.schedules
for select to authenticated using (public.has_workspace_role(workspace_id));
create policy "analysts create schedules" on public.schedules
for insert to authenticated with check (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]));
create policy "analysts enable or pause schedules" on public.schedules
for update to authenticated using (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]))
with check (public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[]));

create policy "members read research jobs" on public.research_jobs
for select to authenticated using (public.has_workspace_role(workspace_id));
create policy "analysts request research" on public.research_jobs
for insert to authenticated with check (
  requested_by = (select auth.uid()) and public.has_workspace_role(workspace_id, array['admin','analyst']::public.member_role[])
);

create policy "members read activity" on public.activity_logs
for select to authenticated using (public.has_workspace_role(workspace_id));

-- Supabase may grant broad privileges to newly-created public tables by default.
-- Reset browser/anonymous table grants, then grant only the actions used by the app.
revoke all on public.workspaces, public.workspace_members, public.categories, public.sources,
  public.opportunities, public.lead_notes, public.schedules, public.research_jobs, public.activity_logs
  from anon, authenticated;
grant select on public.workspaces, public.workspace_members, public.categories, public.sources,
  public.opportunities, public.lead_notes, public.schedules, public.research_jobs, public.activity_logs to authenticated;
grant insert, delete on public.categories to authenticated;
grant update (name, description, keywords, active) on public.categories to authenticated;
grant insert on public.sources, public.schedules, public.lead_notes to authenticated;
grant update (enabled) on public.sources, public.schedules to authenticated;
grant update (status, outreach_draft) on public.opportunities to authenticated;
grant insert on public.research_jobs to authenticated;
grant usage, select on all sequences in schema public to authenticated;
