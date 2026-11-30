GRANT USAGE ON SCHEMA public TO service_role;

GRANT SELECT
ON TABLE public.sources, public.categories
TO service_role;

GRANT SELECT, INSERT, UPDATE
ON TABLE public.opportunities
TO service_role;

GRANT SELECT, UPDATE
ON TABLE public.research_jobs
TO service_role;

GRANT EXECUTE
ON FUNCTION public.enqueue_due_schedules(integer)
TO service_role;

GRANT EXECUTE
ON FUNCTION public.claim_research_jobs(integer)
TO service_role;
