begin;
select plan(5);

select is(
  (select count(*)::integer from public.sources
   where provider = 'api_anything'
     and ((site = 'nih-reporter' and operation = 'searchProjects')
       or (site = 'grants-gov' and operation = 'search_opportunities'))),
  0,
  'unsupported legacy research source definitions have been migrated'
);
select is(
  (select count(*)::integer from public.sources
   where provider = 'api_anything'
     and site = 'clinicaltrials'
     and operation = 'searchStudies'
     and jsonb_typeof(arguments->'criteria') = 'object'
     and arguments->'criteria' ? 'advanced_text_search'),
  0,
  'sources with NIH-only criteria no longer call the ClinicalTrials.gov operation'
);
select ok(
  (select pg_get_constraintdef(oid) like '%grants_gov%'
   from pg_constraint
   where conrelid = 'public.sources'::regclass
     and conname = 'sources_provider_check'),
  'official Grants.gov provider is allowed by the source constraint'
);
select is(
  (select count(*)::integer from public.workspaces where slug = 'inneed-cloud'),
  1,
  'InNeed Cloud workspace remains present'
);
select is(
  (select count(*)::integer from public.workspaces where slug = 'translara'),
  1,
  'Translara workspace remains present'
);

select * from finish();
rollback;
