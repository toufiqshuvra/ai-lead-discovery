-- Repair pre-v1.1 API Anything source definitions that were never installed.
-- Their read-only public endpoints now have fixed official-provider adapters.

alter table public.sources
  drop constraint if exists sources_provider_check;

update public.sources
set provider = 'nih_reporter',
    site = 'nih_reporter',
    operation = 'search',
    arguments = jsonb_build_object(
      'query', coalesce(
        nullif(trim(arguments->>'searchText'), ''),
        nullif(trim(arguments->>'query'), ''),
        nullif(trim(arguments->>'keyword'), ''),
        name
      ),
      'limit', case
        when coalesce(arguments->>'limit', '') ~ '^[0-9]{1,3}$'
          then greatest(1, least(25, (arguments->>'limit')::integer))
        else 25
      end
    ) || case
      when jsonb_typeof(arguments->'fiscalYears') = 'array'
        then jsonb_build_object('fiscal_years', arguments->'fiscalYears')
      else '{}'::jsonb
    end
where provider = 'api_anything'
  and site = 'nih-reporter'
  and operation = 'searchProjects';

update public.sources
set provider = 'grants_gov',
    site = 'grants_gov',
    operation = 'search',
    arguments = jsonb_build_object(
      'query', coalesce(
        nullif(trim(arguments->>'keyword'), ''),
        nullif(trim(arguments->>'query'), ''),
        name
      ),
      'limit', case
        when coalesce(arguments->>'rows', '') ~ '^[0-9]{1,3}$'
          then greatest(1, least(25, (arguments->>'rows')::integer))
        else 25
      end,
      'status', case
        when split_part(coalesce(arguments->>'oppStatuses', 'posted'), '|', 1)
          in ('posted', 'forecasted', 'closed', 'archived')
          then split_part(coalesce(arguments->>'oppStatuses', 'posted'), '|', 1)
        else 'posted'
      end
    )
where provider = 'api_anything'
  and site = 'grants-gov'
  and operation = 'search_opportunities';

alter table public.sources
  add constraint sources_provider_check
  check (provider in ('api_anything', 'nih_reporter', 'europe_pmc', 'clinical_trials', 'crossref', 'grants_gov'));
