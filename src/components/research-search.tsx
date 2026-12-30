
"use client";

import {
  useState,
  type FormEvent,
} from "react";

import { useRouter } from "next/navigation";

import {
  LoaderCircle,
  Search,
  Sparkles,
} from "lucide-react";

import {
  authenticatedFetch,
} from "@/lib/supabase/browser";

import {
  getJobStatusLabel,
  getRequestErrorMessage,
  getSafeActionError,
} from "@/lib/job-status";

type JobStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "blocked"
  | "rate_limited"
  | "pending";

type ResearchJob = {
  id: string;
  status: JobStatus;
  search_keywords?: string[];
  records_found?: number;
  records_added?: number;
  public_message?: string | null;
};

const TERMINAL_STATUSES = new Set<JobStatus>([
  "completed",
  "failed",
  "blocked",
  "rate_limited",
  "pending",
]);

const sleep = (ms: number) =>
  new Promise((resolve) =>
    window.setTimeout(resolve, ms)
  );

export function ResearchSearch({
  workspaceId,
}: {
  workspaceId: string;
}) {
  const router = useRouter();

  const [query, setQuery] = useState("");

  const [job, setJob] =
    useState<ResearchJob | null>(null);

  const [submitting, setSubmitting] =
    useState(false);

  const [error, setError] = useState("");

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const searchQuery = query.trim();

    if (
      searchQuery.length < 3 ||
      submitting
    ) {
      return;
    }

    setSubmitting(true);
    setError("");
    setJob(null);

    let createdId: string | null = null;

    try {
      const response = await authenticatedFetch(
        "/api/jobs",
        {
          method: "POST",

          headers: {
            "content-type": "application/json",
          },

          body: JSON.stringify({
            workspace_id: workspaceId,
            search_query: searchQuery,
          }),
        }
      );

      const created = await response.json();

      if (
        !response.ok ||
        typeof created.id !== "string"
      ) {
        throw new Error(
          getRequestErrorMessage(response.status)
        );
      }

      createdId = created.id;

      setJob(created as ResearchJob);

      for (
        let attempt = 0;
        attempt < 180;
        attempt += 1
      ) {
        await sleep(5000);

        const statusResponse =
          await authenticatedFetch(
            `/api/jobs/${created.id}`,
            {
              cache: "no-store",
            }
          );

        const current =
          await statusResponse.json();

        if (!statusResponse.ok) {
          throw new Error(
            getRequestErrorMessage(
              statusResponse.status
            )
          );
        }

        setJob(current as ResearchJob);

        if (
          TERMINAL_STATUSES.has(current.status)
        ) {
          router.refresh();
          return;
        }
      }

      setError(
        "Research is still running. You can leave this page; results will appear when it finishes."
      );
    } catch (caught) {
      setError(
        createdId
          ? "We could not check your research status. Review your job history before starting another search."
          : getSafeActionError(
              caught,
              "We could not confirm that research started. Check your job history before trying again."
            )
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="research-search-heading"
      className="research-search-card mb-6 rounded-2xl border border-[#cbe5e1] bg-gradient-to-br from-[#f3fbf9] to-white p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="research-search-icon grid size-10 shrink-0 place-items-center rounded-xl bg-[#e1f3ef] text-[#087f78]">
          <Sparkles size={19} />
        </span>

        <div className="min-w-0 flex-1">
          <h2
            id="research-search-heading"
            className="research-search-heading font-semibold"
          >
            Research a topic
          </h2>

          <p className="research-search-description mt-1 text-sm leading-5 text-[var(--muted)]">
            Describe a business need or research
            question. Signal Desk selects public
            sources, checks results, and finds
            relevant leads and articles.
          </p>

          <form
            onSubmit={submit}
            className="mt-4 flex flex-col gap-2 sm:flex-row"
          >
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">
                Research topic or business
                requirement
              </span>

              <Search
                size={16}
                aria-hidden="true"
                className="absolute left-3 top-3.5 text-slate-400"
              />

              <input
                value={query}
                onChange={(event) =>
                  setQuery(event.target.value)
                }
                maxLength={500}
                minLength={3}
                required
                disabled={submitting}
                placeholder="e.g. University grants for digital health interventions"
                className="research-search-input w-full rounded-xl border-slate-200 bg-white py-3 pl-9 pr-3 text-sm text-slate-800 focus:border-[#087f78] focus:ring-[#087f78] disabled:opacity-60"
              />
            </label>

            <button
              type="submit"
              disabled={
                submitting ||
                query.trim().length < 3
              }
              className="research-search-button inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#087f78] px-5 text-sm font-semibold text-white hover:bg-[#05635e] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submitting ? (
                <LoaderCircle
                  size={16}
                  className="animate-spin"
                />
              ) : (
                <Search size={16} />
              )}

              {submitting
                ? "Researching…"
                : "Search public sources"}
            </button>
          </form>

          {job && (
            <p
              role="status"
              aria-live="polite"
              className="mt-3 text-xs text-slate-600"
            >
              Research · {getJobStatusLabel(job)}

              {job.status === "completed" &&
                ` · ${job.records_added ?? 0} new results from ${job.records_found ?? 0} records`}

              {job.search_keywords?.length
                ? ` · Keywords: ${job.search_keywords.join(", ")}`
                : ""}

              {job.public_message && (
                <span className="block text-amber-800">
                  {job.public_message}
                </span>
              )}

              {job.status !== "completed" &&
                TERMINAL_STATUSES.has(job.status) && (
                  <span className="mt-1 block">
                    <a
                      className="font-medium text-[#087f78] underline"
                      href={`/sources?workspace=${encodeURIComponent(workspaceId)}`}
                    >
                      View research jobs
                    </a>

                    <span className="block break-all text-[10px] text-slate-500">
                      Support reference: {job.id}
                    </span>
                  </span>
                )}
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="mt-3 text-xs text-rose-700"
            >
              {error}{" "}

              <a
                className="font-medium underline"
                href={`/sources?workspace=${encodeURIComponent(workspaceId)}`}
              >
                View research jobs
              </a>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
