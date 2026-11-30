-- A ClinicalTrials.gov API Anything source was configured with NIH RePORTER criteria.
-- Route that source through the fixed official NIH adapter and preserve its search intent.
update public.sources
set provider = 'nih_reporter',
    site = 'nih_reporter',
    operation = 'search',
    arguments = jsonb_build_object(
      'query', coalesce(
        nullif(trim(arguments #>> '{criteria,advanced_text_search,search_text}'), ''),
        nullif(trim(arguments->>'searchText'), ''),
        nullif(trim(arguments->>'query'), ''),
        name
      ),
      'limit', case
        when coalesce(arguments->>'limit', '') ~ '^[0-9]{1,3}$'
          then greatest(1, least(25, (arguments->>'limit')::integer))
        else 25
      end
    ) || case
      when jsonb_typeof(arguments #> '{criteria,fiscal_years}') = 'array'
        then jsonb_build_object('fiscal_years', arguments #> '{criteria,fiscal_years}')
      else '{}'::jsonb
    end
where provider = 'api_anything'
  and site = 'clinicaltrials'
  and operation = 'searchStudies'
  and jsonb_typeof(arguments->'criteria') = 'object'
  and arguments->'criteria' ? 'advanced_text_search';
