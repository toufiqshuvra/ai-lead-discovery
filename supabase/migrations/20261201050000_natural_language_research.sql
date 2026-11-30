-- Natural-language research jobs use the same workspace queue as configured sources.
alter table public.research_jobs
  alter column source_id drop not null,
  add column search_query text check (search_query is null or length(trim(search_query)) between 3 and 500),
  add column search_keywords text[] not null default '{}',
  add column search_plan jsonb not null default '[]'::jsonb
    check (jsonb_typeof(search_plan) = 'array');

alter table public.opportunities
  add column record_type text not null default 'lead'
    check (record_type in ('lead', 'article')),
  add column ai_summary text not null default '';

create index research_jobs_search_queue_idx
  on public.research_jobs(created_at)
  where status = 'queued' and search_query is not null;

create or replace function public.save_research_opportunity(p_opportunity jsonb, p_dedupe_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_existing_id uuid;
begin
  v_workspace_id := (p_opportunity->>'workspace_id')::uuid;
  if v_workspace_id is null or p_dedupe_key is null or length(p_dedupe_key) > 2048 then
    raise exception 'Invalid research opportunity identity';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_workspace_id::text || ':' || p_dedupe_key, 0)
  );

  select o.id into v_existing_id
  from public.opportunities o
  where o.workspace_id = v_workspace_id
    and (
      ('doi:' || lower(trim(coalesce(o.raw_record->>'doi', o.raw_record->>'DOI', ''))) = p_dedupe_key)
      or (
        o.url is not null
        and 'url:' || lower(regexp_replace(
          regexp_replace(
            regexp_replace(split_part(o.url, '?', 1), '^https?://', '', 'i'),
            '#.*$', ''
          ),
          '/+$', ''
        )) = p_dedupe_key
      )
      or ('source:' || coalesce(o.source_id::text, '') || ':' || o.external_id = p_dedupe_key)
    )
  limit 1
  for update;

  if found then
    return false;
  end if;

  insert into public.opportunities (
    workspace_id, source_id, external_id, title, company, description, url, published_at,
    category_id, ai_relevance_score, ai_classification, ai_explanation, ai_summary,
    record_type, outreach_draft, status, raw_record, research_metadata
  ) values (
    v_workspace_id,
    nullif(p_opportunity->>'source_id', '')::uuid,
    p_opportunity->>'external_id',
    p_opportunity->>'title',
    nullif(p_opportunity->>'company', ''),
    coalesce(p_opportunity->>'description', ''),
    nullif(p_opportunity->>'url', ''),
    nullif(p_opportunity->>'published_at', '')::timestamptz,
    nullif(p_opportunity->>'category_id', '')::uuid,
    nullif(p_opportunity->>'ai_relevance_score', '')::smallint,
    nullif(p_opportunity->>'ai_classification', ''),
    nullif(p_opportunity->>'ai_explanation', ''),
    coalesce(p_opportunity->>'ai_summary', ''),
    coalesce(nullif(p_opportunity->>'record_type', ''), 'lead'),
    nullif(p_opportunity->>'outreach_draft', ''),
    coalesce(nullif(p_opportunity->>'status', ''), 'new')::public.lead_status,
    coalesce(p_opportunity->'raw_record', '{}'::jsonb),
    coalesce(p_opportunity->'research_metadata', '{}'::jsonb)
  );
  return true;
end;
$$;
revoke all on function public.save_research_opportunity(jsonb, text) from public, anon, authenticated;
grant execute on function public.save_research_opportunity(jsonb, text) to service_role;

-- Browser clients enqueue only through this checked RPC, never by writing worker-owned fields.
revoke insert on public.research_jobs from public, anon, authenticated;

create or replace function public.request_research_job(
  p_workspace_id uuid,
  p_source_id uuid default null,
  p_search_query text default null
)
returns table (id uuid, status public.job_status, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_query text := nullif(trim(p_search_query), '');
  v_id uuid;
  v_status public.job_status;
  v_created_at timestamptz;
begin
  if auth.uid() is null
    or not public.has_workspace_role(p_workspace_id, array['admin', 'analyst']::public.member_role[])
  then
    raise exception 'Analyst access to this workspace is required' using errcode = '42501';
  end if;

  if not public.is_workspace_active(p_workspace_id) then
    raise exception 'Workspace is archived' using errcode = '23514';
  end if;

  if v_query is not null then
    if length(v_query) < 3 or length(v_query) > 500 or p_source_id is not null then
      raise exception 'Provide a 3-500 character query without a source' using errcode = '22023';
    end if;
  elsif p_source_id is null or not exists (
    select 1
    from public.sources s
    where s.id = p_source_id
      and s.workspace_id = p_workspace_id
      and s.enabled
      and s.archived_at is null
  ) then
    raise exception 'An enabled source in this workspace is required' using errcode = '22023';
  end if;

  insert into public.research_jobs(workspace_id, source_id, requested_by, search_query)
  values (p_workspace_id, p_source_id, auth.uid(), v_query)
  returning research_jobs.id, research_jobs.status, research_jobs.created_at
    into v_id, v_status, v_created_at;

  id := v_id;
  status := v_status;
  created_at := v_created_at;
  return next;
end;
$$;

revoke all on function public.request_research_job(uuid, uuid, text) from public, anon;
grant execute on function public.request_research_job(uuid, uuid, text) to authenticated;

create or replace function public.retry_research_job(p_job_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.research_jobs%rowtype;
begin
  select j.* into v_job
  from public.research_jobs j
  where j.id = p_job_id
  for update;

  if not found
    or not public.has_workspace_role(v_job.workspace_id, array['admin', 'analyst']::public.member_role[])
    or v_job.status <> 'failed'
    or v_job.attempts >= v_job.max_attempts
    or (
      v_job.search_query is null
      and not exists (
        select 1 from public.sources s
        where s.id = v_job.source_id
          and s.enabled
          and s.archived_at is null
          and s.workspace_id = v_job.workspace_id
      )
    )
  then
    return false;
  end if;

  update public.research_jobs
  set status = 'queued', error_message = null, result_reason = null, finished_at = null
  where research_jobs.id = p_job_id;
  return true;
end;
$$;

revoke all on function public.retry_research_job(uuid) from public, anon;
grant execute on function public.retry_research_job(uuid) to authenticated;
