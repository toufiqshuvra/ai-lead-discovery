-- Signal Desk v1.1: official research providers, safe retries, and normalized metadata.

alter table public.sources
  add column provider text not null default 'api_anything';

alter table public.sources
  add constraint sources_provider_check
  check (provider in ('api_anything', 'nih_reporter', 'europe_pmc', 'clinical_trials', 'crossref'));

alter table public.opportunities
  add column research_metadata jsonb not null default '{}'::jsonb
  check (jsonb_typeof(research_metadata) = 'object');

alter table public.research_jobs
  add column max_attempts smallint not null default 3
  check (max_attempts between 1 and 10);

grant update (name, site, operation, arguments, category_id, provider, terms_url, enabled, archived_at)
  on public.sources to authenticated;

-- Note management requires an analyst/admin membership; analysts may manage their own notes,
-- while admins may manage notes across their workspace.
drop policy if exists "authors and admins update lead notes" on public.lead_notes;
create policy "authors and admins update lead notes" on public.lead_notes
for update to authenticated
using (
  public.has_workspace_role(workspace_id, array['admin', 'analyst']::public.member_role[])
  and (
    author_id = (select auth.uid())
    or public.has_workspace_role(workspace_id, array['admin']::public.member_role[])
  )
)
with check (
  public.has_workspace_role(workspace_id, array['admin', 'analyst']::public.member_role[])
  and (
    author_id = (select auth.uid())
    or public.has_workspace_role(workspace_id, array['admin']::public.member_role[])
  )
);

drop policy if exists "authors and admins delete lead notes" on public.lead_notes;
create policy "authors and admins delete lead notes" on public.lead_notes
for delete to authenticated
using (
  public.has_workspace_role(workspace_id, array['admin', 'analyst']::public.member_role[])
  and (
    author_id = (select auth.uid())
    or public.has_workspace_role(workspace_id, array['admin']::public.member_role[])
  )
);

create or replace function public.log_note_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    insert into public.activity_logs(workspace_id, opportunity_id, actor_id, event_type, details)
    values (new.workspace_id, new.opportunity_id, (select auth.uid()), 'note_edited',
      jsonb_build_object('note_id', new.id));
    return new;
  end if;
  insert into public.activity_logs(workspace_id, opportunity_id, actor_id, event_type, details)
  values (old.workspace_id, old.opportunity_id, (select auth.uid()), 'note_deleted',
    jsonb_build_object('note_id', old.id));
  return old;
end;
$$;
create trigger lead_note_change_activity
after update or delete on public.lead_notes
for each row execute function public.log_note_change();

-- Save each result under a transaction-scoped identity lock. Existing leads are left untouched,
-- preserving pipeline state, notes, and manually edited outreach across repeated research.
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
        and 'url:' || lower(regexp_replace(regexp_replace(split_part(o.url, '?', 1), '#.*$', ''), '/+$', '')) = p_dedupe_key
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
    category_id, ai_relevance_score, ai_classification, ai_explanation, outreach_draft,
    status, raw_record, research_metadata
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

-- Recover abandoned worker claims; terminal failures remain available for an explicit retry.
create or replace function public.claim_research_jobs(p_limit integer default 5)
returns setof public.research_jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.research_jobs j
    set status = case when j.attempts >= j.max_attempts then 'failed'::public.job_status else 'queued'::public.job_status end,
        error_message = 'Worker claim expired; job recovered for retry.',
        result_reason = 'Worker claim expired; job recovered for retry.',
        finished_at = case when j.attempts >= j.max_attempts then now() else null end
    where j.status = 'running'
      and j.started_at < now() - interval '30 minutes';

  return query
  with selected as (
    select j.id
    from public.research_jobs j
    where j.status = 'queued'
      and j.attempts < j.max_attempts
    order by j.created_at
    for update skip locked
    limit greatest(1, least(p_limit, 50))
  )
  update public.research_jobs j
    set status = 'running', attempts = j.attempts + 1, started_at = now(),
        finished_at = null, error_message = null
    from selected
    where j.id = selected.id
  returning j.*;
end;
$$;
revoke all on function public.claim_research_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_research_jobs(integer) to service_role;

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
    or not exists (
      select 1 from public.sources s
      where s.id = v_job.source_id and s.enabled and s.archived_at is null
    )
  then
    return false;
  end if;

  update public.research_jobs
  set status = 'queued', error_message = null, result_reason = null, finished_at = null
  where id = p_job_id;
  return true;
end;
$$;
revoke all on function public.retry_research_job(uuid) from public, anon;
grant execute on function public.retry_research_job(uuid) to authenticated;
