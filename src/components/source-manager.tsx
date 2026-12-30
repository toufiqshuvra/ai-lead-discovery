
"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import {
  AlertTriangle,
  Archive,
  Clock3,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";

import { SOURCE_PROVIDERS } from "@/lib/source-schema";
import { authenticatedFetch } from "@/lib/supabase/browser";

import {
  getJobStatusLabel,
  getRequestErrorMessage,
  getSafeActionError,
} from "@/lib/job-status";

type Provider = typeof SOURCE_PROVIDERS[number];

type Source = {
  id: string;
  workspace_id: string;
  name: string;
  site: string;
  operation: string;
  arguments: Record<string, unknown>;
  provider: Provider;
  enabled: boolean;
  archived_at?: string | null;
  terms_url: string | null;
};

type Schedule = {
  id: string;
  source_id: string;
  name: string;
  interval_minutes: number;
  enabled: boolean;
  next_run_at: string;
};

type Job = {
  id: string;
  source_id: string | null;
  search_query?: string | null;
  status: string;
  created_at: string;
  public_message?: string | null;
  attempts?: number;
  max_attempts?: number;
  records_added: number;
  records_found?: number;
};

const PAGE_SIZE = 10;

const providerLabels: Record<Provider, string> = {
  api_anything: "API Anything",
  nih_reporter: "NIH RePORTER",
  europe_pmc: "Europe PMC",
  clinical_trials: "ClinicalTrials.gov",
  crossref: "Crossref",
  grants_gov: "Grants.gov",
};

function isProvider(
  value: string
): value is Provider {
  return SOURCE_PROVIDERS.some(
    (provider) => provider === value
  );
}

function argumentText(source?: Source | null) {
  return JSON.stringify(
    source?.arguments ?? {
      query: "cloud migration",
    },
    null,
    2
  );
}

function displayError(job: Job) {
  if (
    job.status === "queued" ||
    job.status === "running" ||
    job.status === "completed"
  ) {
    return "";
  }

  return job.public_message ?? "";
}

export function SourceManager({
  workspaceId,
  sources,
  schedules,
  jobs,
  canEdit,
}: {
  workspaceId: string;
  sources: Source[];
  schedules: Schedule[];
  jobs: Job[];
  canEdit: boolean;
}) {
  const router = useRouter();

  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [busy, setBusy] =
    useState<string | null>(null);

  const [sourceModalOpen, setSourceModalOpen] =
    useState(false);

  const [editingSource, setEditingSource] =
    useState<Source | null>(null);

  const [provider, setProvider] =
    useState<Provider>("api_anything");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [sourcePage, setSourcePage] = useState(1);
  const [jobRows, setJobRows] = useState(jobs);

  async function submit(
    path: string,
    method: "POST" | "PATCH",
    body: unknown
  ) {
    const response = await authenticatedFetch(path, {
      method,

      headers: {
        "content-type": "application/json",
      },

      body: JSON.stringify(body),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        getRequestErrorMessage(response.status)
      );
    }

    return result;
  }

  function openSourceModal(source?: Source) {
    setEditingSource(source ?? null);

    setProvider(
      source?.provider ?? "api_anything"
    );

    setErrorMessage("");
    setSourceModalOpen(true);
  }

  async function saveSource(formData: FormData) {
    setNotice("");
    setErrorMessage("");
    setBusy("source");

    try {
      let args: Record<string, unknown>;

      if (provider === "api_anything") {
        try {
          const parsed: unknown = JSON.parse(
            String(formData.get("arguments") || "{}")
          );

          if (
            !parsed ||
            Array.isArray(parsed) ||
            typeof parsed !== "object"
          ) {
            throw new Error();
          }

          args = parsed as Record<string, unknown>;

        } catch {
          throw new Error(
            "Arguments must be a valid JSON object."
          );
        }
      } else {
        const query = String(
          formData.get("query") ?? ""
        ).trim();

        if (!query) {
          throw new Error(
            "Enter a research query."
          );
        }

        args = {
          query,
          limit: Number(
            formData.get("limit") || 25
          ),
        };

        if (provider === "grants_gov") {
          args.status = String(
            formData.get("status") || "posted"
          );
        } else {
          args.affiliation = String(
            formData.get("affiliation") ?? ""
          ).trim();

          args.from_date = String(
            formData.get("from_date") ?? ""
          ).trim();

          args.to_date = String(
            formData.get("to_date") ?? ""
          ).trim();

          for (const key of [
            "affiliation",
            "from_date",
            "to_date",
          ] as const) {
            if (!args[key]) {
              delete args[key];
            }
          }

          if (provider === "nih_reporter") {
            const years = String(
              formData.get("fiscal_years") ?? ""
            )
              .split(",")
              .map((year) => year.trim())
              .filter(Boolean)
              .map(Number)
              .filter(Number.isInteger);

            if (years.length) {
              args.fiscal_years = years;
            }
          }
        }
      }

      const sourceData = {
        workspace_id: workspaceId,

        name: String(
          formData.get("name") ?? ""
        ),

        provider,

        site:
          provider === "api_anything"
            ? String(formData.get("site") ?? "")
            : provider,

        operation:
          provider === "api_anything"
            ? String(formData.get("operation") ?? "")
            : "search",

        arguments: args,

        category_id: null,

        terms_url:
          String(
            formData.get("terms_url") ?? ""
          ).trim() || null,
      };

      await submit(
        editingSource
          ? `/api/sources/${editingSource.id}`
          : "/api/sources",

        editingSource ? "PATCH" : "POST",

        sourceData
      );

      setSourceModalOpen(false);

      setNotice(
        editingSource
          ? "Research source updated."
          : "Research source added."
      );

      router.refresh();

    } catch (error) {
      setErrorMessage(
        getSafeActionError(
          error,
          "Could not save source."
        )
      );
    } finally {
      setBusy(null);
    }
  }

  async function addSchedule(
    formData: FormData
  ) {
    setNotice("");
    setErrorMessage("");
    setBusy("schedule");

    try {
      await submit("/api/schedules", "POST", {
        workspace_id: workspaceId,
        source_id: formData.get("source_id"),
        name: formData.get("name"),
        interval_minutes: Number(
          formData.get("interval_minutes")
        ),
      });

      setNotice(
        "Research schedule created."
      );

      router.refresh();

    } catch (error) {
      setErrorMessage(
        getSafeActionError(
          error,
          "Could not create schedule."
        )
      );
    } finally {
      setBusy(null);
    }
  }

  async function updateEnabled(
    kind: "sources" | "schedules",
    id: string,
    enabled: boolean
  ) {
    setNotice("");
    setErrorMessage("");
    setBusy(id);

    try {
      await submit(
        `/api/${kind}/${id}`,
        "PATCH",
        { enabled }
      );

      setNotice(
        enabled
          ? "Item enabled."
          : "Item paused."
      );

      router.refresh();

    } catch (error) {
      setErrorMessage(
        getSafeActionError(
          error,
          "Could not update item."
        )
      );
    } finally {
      setBusy(null);
    }
  }

  async function archiveSource(source: Source) {
    if (
      !window.confirm(
        `Archive “${source.name}”? It will be disabled and kept for existing research history.`
      )
    ) {
      return;
    }

    setNotice("");
    setErrorMessage("");
    setBusy(source.id);

    try {
      await submit(
        `/api/sources/${source.id}`,
        "PATCH",
        {
          archived: true,
        }
      );

      setNotice(
        `“${source.name}” archived.`
      );

      router.refresh();

    } catch (error) {
      setErrorMessage(
        getSafeActionError(
          error,
          "Could not archive source."
        )
      );
    } finally {
      setBusy(null);
    }
  }

  async function queueResearch(source: Source) {
    setNotice("");
    setErrorMessage("");

    setBusy(`run:${source.id}`);

    try {
      const job = await submit(
        "/api/jobs",
        "POST",
        {
          workspace_id: workspaceId,
          source_id: source.id,
        }
      );

      setJobRows((previous) =>
        [
          {
            id: job.id,
            source_id: source.id,
            status: job.status,
            created_at: job.created_at,
            public_message: null,
            records_added: 0,
          },
          ...previous,
        ].slice(0, 20)
      );

      setNotice(
        `Research queued for “${source.name}”. You can run it again after this request completes.`
      );

    } catch (error) {
      setErrorMessage(
        getSafeActionError(
          error,
          "Could not queue research."
        )
      );
    } finally {
      setBusy(null);
    }
  }

  async function retryJob(job: Job) {
    setErrorMessage("");
    setNotice("");
    setBusy(`retry:${job.id}`);

    try {
      await submit(
        `/api/jobs/${job.id}/retry`,
        "POST",
        {}
      );

      setJobRows((previous) =>
        previous.map((item) =>
          item.id === job.id
            ? {
                ...item,
                status: "queued",
                public_message: null,
              }
            : item
        )
      );

      setNotice(
        "Research job queued for retry."
      );

    } catch (error) {
      setErrorMessage(
        getSafeActionError(
          error,
          "Could not retry research job."
        )
      );
    } finally {
      setBusy(null);
    }
  }

  const filteredSources = useMemo(
    () =>
      sources.filter((source) => {
        const matchesText =
          `${source.name} ${source.site} ${source.operation}`
            .toLowerCase()
            .includes(
              search.trim().toLowerCase()
            );

        const matchesStatus =
          statusFilter === "all" ||
          (
            statusFilter === "enabled"
              ? source.enabled
              : !source.enabled
          );

        const matchesProvider =
          providerFilter === "all" ||
          source.provider === providerFilter;

        return (
          matchesText &&
          matchesStatus &&
          matchesProvider
        );
      }),
    [
      sources,
      search,
      statusFilter,
      providerFilter,
    ]
  );

  const pageCount = Math.max(
    1,
    Math.ceil(
      filteredSources.length / PAGE_SIZE
    )
  );

  const currentPage = Math.min(
    sourcePage,
    pageCount
  );

  const visibleSources = filteredSources.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const sourceNames = new Map(
    sources.map((source) => [
      source.id,
      source.name,
    ])
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {canEdit && (
          <button
            onClick={() => openSourceModal()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#087f78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#05635e]"
          >
            <Plus size={16} />
            Add source
          </button>
        )}
      </div>

      {notice && (
        <p
          role="status"
          className="rounded-xl bg-[#e7f5f1] p-3 text-sm text-[#05635e]"
        >
          {notice}
        </p>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {errorMessage}
        </p>
      )}

      <section className="rounded-2xl border border-[var(--line)] bg-white p-4 sm:p-5">

        <div className="mb-4 flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#e7f5f1] text-[#087f78]">
            <Radio size={17} />
          </span>

          <div>
            <h2 className="font-semibold">
              Research sources
            </h2>

            <p className="text-xs text-[var(--muted)]">
              {filteredSources.length} source
              {filteredSources.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(12rem,1fr)_auto_auto]">

          <input
            aria-label="Search sources"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setSourcePage(1);
            }}
            placeholder="Search sources…"
            className="rounded-lg border-slate-200 py-2 text-sm"
          />

          <select
            aria-label="Filter by source status"
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setSourcePage(1);
            }}
            className="rounded-lg border-slate-200 py-2 text-sm"
          >
            <option value="all">
              All statuses
            </option>
            <option value="enabled">
              Enabled
            </option>
            <option value="paused">
              Paused
            </option>
          </select>

          <select
            aria-label="Filter by provider"
            value={providerFilter}
            onChange={(event) => {
              setProviderFilter(event.target.value);
              setSourcePage(1);
            }}
            className="rounded-lg border-slate-200 py-2 text-sm"
          >
            <option value="all">
              All providers
            </option>

            {SOURCE_PROVIDERS.map((item) => (
              <option
                key={item}
                value={item}
              >
                {providerLabels[item]}
              </option>
            ))}
          </select>
        </div>

        {visibleSources.length ? (
          <div className="divide-y divide-slate-100">
            {visibleSources.map((source) => (
              <div
                key={source.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">

                  <div className="flex flex-wrap items-center gap-2">

                    <p className="truncate text-sm font-semibold">
                      {source.name}
                    </p>

                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        source.enabled
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {source.enabled
                        ? "Enabled"
                        : "Paused"}
                    </span>

                    <span className="text-[10px] text-[var(--muted)]">
                      {providerLabels[source.provider] ??
                        source.provider}
                    </span>
                  </div>

                  <p className="mt-1 truncate text-xs text-[var(--muted)]">
                    {source.provider === "api_anything"
                      ? (
                        <code>
                          {source.site}.{source.operation}
                        </code>
                      )
                      : String(
                          source.arguments.query ??
                          "Research query"
                        )}

                    {source.terms_url && (
                      <>
                        {" · "}
                        <a
                          className="text-[#087f78] underline"
                          href={source.terms_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          terms
                        </a>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <button
                    aria-busy={
                      busy === `run:${source.id}`
                    }
                    disabled={
                      !canEdit ||
                      !source.enabled ||
                      busy === `run:${source.id}`
                    }
                    onClick={() =>
                      queueResearch(source)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#123e43] px-2.5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    <Play size={12} />

                    {busy === `run:${source.id}`
                      ? "Queueing…"
                      : "Run once"}
                  </button>

                  {canEdit && (
                    <button
                      disabled={busy === source.id}
                      onClick={() =>
                        openSourceModal(source)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40"
                    >
                      <Pencil size={12} />
                      Edit
                    </button>
                  )}

                  {canEdit && (
                    <button
                      disabled={busy === source.id}
                      onClick={() =>
                        updateEnabled(
                          "sources",
                          source.id,
                          !source.enabled
                        )
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40"
                    >
                      {source.enabled
                        ? "Pause"
                        : "Enable"}
                    </button>
                  )}

                  {canEdit && (
                    <button
                      disabled={busy === source.id}
                      onClick={() =>
                        archiveSource(source)
                      }
                      aria-label={`Archive ${source.name}`}
                      title="Archive source"
                      className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 disabled:opacity-40"
                    >
                      <Archive size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-[var(--muted)]">
            No sources match these filters.
          </p>
        )}

        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-[var(--muted)]">

          <span>
            Page {currentPage} of {pageCount}
            {" · "}
            {PAGE_SIZE} per page
          </span>

          <div className="flex gap-2">
            <button
              disabled={currentPage <= 1}
              onClick={() =>
                setSourcePage((page) => page - 1)
              }
              className="rounded-md border border-slate-200 px-2.5 py-1.5 disabled:opacity-40"
            >
              Previous
            </button>

            <button
              disabled={
                currentPage >= pageCount
              }
              onClick={() =>
                setSourcePage((page) => page + 1)
              }
              className="rounded-md border border-slate-200 px-2.5 py-1.5 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-[.8fr_1.2fr]">

        <div className="rounded-2xl border border-[var(--line)] bg-white p-4 sm:p-5">

          <div className="mb-3 flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-[#f1eef9] text-[#72509d]">
              <Clock3 size={15} />
            </span>

            <div>
              <h2 className="text-sm font-semibold">
                Scheduled research
              </h2>
              <p className="text-[11px] text-[var(--muted)]">
                Runs on the worker.
              </p>
            </div>
          </div>

          {schedules.length ? (
            <div className="divide-y divide-slate-100">
              {schedules.map((schedule) => (
                <div
                  key={schedule.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">
                      {schedule.name}
                    </p>

                    <p className="truncate text-[10px] text-[var(--muted)]">
                      {sourceNames.get(schedule.source_id) ??
                        "Source"}
                      {" · every "}
                      {schedule.interval_minutes}m
                      {" · "}
                      {schedule.enabled
                        ? "active"
                        : "paused"}
                    </p>
                  </div>

                  <button
                    disabled={
                      !canEdit ||
                      busy === schedule.id
                    }
                    onClick={() =>
                      updateEnabled(
                        "schedules",
                        schedule.id,
                        !schedule.enabled
                      )
                    }
                    className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold disabled:opacity-40"
                  >
                    {schedule.enabled
                      ? "Pause"
                      : "Enable"}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-2 text-xs text-[var(--muted)]">
              No schedules yet.
            </p>
          )}

          {canEdit &&
            sources.some(
              (source) => source.enabled
            ) && (
              <form
                action={addSchedule}
                className="mt-3 grid gap-2 border-t border-slate-100 pt-3"
              >
                <p className="text-xs font-semibold">
                  New schedule
                </p>

                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    required
                    name="name"
                    placeholder="Schedule name"
                    className="rounded-lg border-slate-200 py-2 text-xs"
                  />

                  <select
                    required
                    name="source_id"
                    className="rounded-lg border-slate-200 py-2 text-xs"
                  >
                    {sources
                      .filter(
                        (source) => source.enabled
                      )
                      .map((source) => (
                        <option
                          key={source.id}
                          value={source.id}
                        >
                          {source.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex-1 text-[10px] text-slate-600">
                    Interval minutes

                    <input
                      required
                      type="number"
                      min={15}
                      max={525600}
                      defaultValue={1440}
                      name="interval_minutes"
                      className="mt-1 w-full rounded-lg border-slate-200 py-1.5 text-xs"
                    />
                  </label>

                  <button
                    disabled={busy === "schedule"}
                    className="mt-4 rounded-lg bg-[#087f78] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Add schedule
                  </button>
                </div>
              </form>
            )}
        </div>

        <div className="rounded-2xl border border-[var(--line)] bg-white p-4 sm:p-5">

          <div className="mb-3 flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-[#fbf4df] text-[#946d13]">
              <ShieldCheck size={15} />
            </span>

            <div>
              <h2 className="text-sm font-semibold">
                Research jobs
              </h2>

              <p className="text-[11px] text-[var(--muted)]">
                Review research activity, results,
                and available retry options.
              </p>
            </div>
          </div>

          {jobRows.length ? (
            <div className="divide-y divide-slate-100">
              {jobRows.map((job) => {
                const details = displayError(job);

                return (
                  <div
                    key={job.id}
                    className="flex flex-col gap-1.5 py-2 text-xs sm:flex-row sm:items-center"
                  >
                    <span className="w-24 shrink-0 text-[10px] text-[var(--muted)]">
                      {new Date(
                        job.created_at
                      ).toLocaleString()}
                    </span>

                    <span className="min-w-0 flex-1 truncate font-medium">
                      {job.search_query
                        ? `Topic: ${job.search_query}`
                        : sourceNames.get(
                            job.source_id ?? ""
                          ) ?? "Archived source"}
                    </span>

                    <span className="w-28 shrink-0 font-semibold">
                      {getJobStatusLabel(job)}
                      {job.records_added
                        ? ` · +${job.records_added}`
                        : ""}
                    </span>

                    {details ? (
                      <details className="min-w-0 flex-1">
                        <summary className="max-w-full cursor-pointer truncate text-[10px] text-amber-800">
                          {details.length > 100
                            ? `${details.slice(0, 100)}…`
                            : details}
                        </summary>

                        <p className="mt-1 break-words rounded bg-amber-50 p-2 text-[10px] leading-4 text-amber-950">
                          {details}

                          <span className="mt-1 block break-all text-slate-600">
                            Support reference: {job.id}
                          </span>
                        </p>
                      </details>
                    ) : (
                      <span className="flex-1" />
                    )}

                    {canEdit &&
                      job.status === "failed" &&
                      (job.attempts ?? 0) <
                        (job.max_attempts ?? 3) && (
                        <button
                          disabled={
                            busy === `retry:${job.id}`
                          }
                          onClick={() =>
                            retryJob(job)
                          }
                          title="Retry failed job"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold disabled:opacity-40"
                        >
                          <RefreshCw size={11} />
                          Retry
                        </button>
                      )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-3 text-xs text-[var(--muted)]">
              No research jobs have run.
            </p>
          )}
        </div>
      </section>

      {sourceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6">

          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="source-modal-title"
            className="my-auto max-h-[95vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#087f78]">
                  Research source
                </p>

                <h2
                  id="source-modal-title"
                  className="mt-1 text-xl font-semibold"
                >
                  {editingSource
                    ? "Edit source"
                    : "Add source"}
                </h2>

                <p className="mt-1 text-xs text-[var(--muted)]">
                  Public read-only discovery.
                  Confirm each provider&apos;s terms before scheduling.
                </p>
              </div>

              <button
                onClick={() =>
                  setSourceModalOpen(false)
                }
                aria-label="Close source form"
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <form
              action={saveSource}
              className="grid gap-3 sm:grid-cols-2"
            >
              <label className="text-xs font-medium text-slate-700">
                Source name

                <input
                  required
                  name="name"
                  defaultValue={
                    editingSource?.name ?? ""
                  }
                  placeholder="Research source"
                  className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                />
              </label>

              <label className="text-xs font-medium text-slate-700">
                Provider

                <select
                  name="provider"
                  value={provider}
                  onChange={(event) => {
                    if (
                      isProvider(event.target.value)
                    ) {
                      setProvider(event.target.value);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                >
                  {SOURCE_PROVIDERS.map((item) => (
                    <option
                      key={item}
                      value={item}
                    >
                      {providerLabels[item]}
                    </option>
                  ))}
                </select>
              </label>

              {provider === "api_anything" ? (
                <>
                  <label className="text-xs font-medium text-slate-700">
                    Installed site ID

                    <input
                      required
                      name="site"
                      defaultValue={
                        editingSource?.site ?? ""
                      }
                      placeholder="e.g. research-source-id"
                      className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                    />
                  </label>

                  <label className="text-xs font-medium text-slate-700">
                    Read operation

                    <input
                      required
                      name="operation"
                      defaultValue={
                        editingSource?.operation ?? ""
                      }
                      placeholder="searchByDate"
                      className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                    />
                  </label>

                  <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                    JSON arguments

                    <textarea
                      name="arguments"
                      rows={4}
                      defaultValue={
                        argumentText(editingSource)
                      }
                      className="mt-1 w-full rounded-lg border-slate-200 font-mono text-xs"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                    Research keywords

                    <input
                      required
                      name="query"
                      defaultValue={String(
                        editingSource?.arguments.query ??
                        ""
                      )}
                      placeholder="digital health interventions"
                      className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                    />
                  </label>

                  {provider === "grants_gov" ? (
                    <>
                      <label className="text-xs font-medium text-slate-700">
                        Opportunity status

                        <select
                          name="status"
                          defaultValue={String(
                            editingSource?.arguments.status ??
                            "posted"
                          )}
                          className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                        >
                          <option value="posted">
                            Posted
                          </option>
                          <option value="forecasted">
                            Forecasted
                          </option>
                          <option value="closed">
                            Closed
                          </option>
                          <option value="archived">
                            Archived
                          </option>
                        </select>
                      </label>

                      <label className="text-xs font-medium text-slate-700">
                        Maximum results (25 max)

                        <input
                          required
                          type="number"
                          name="limit"
                          min={1}
                          max={25}
                          defaultValue={Number(
                            editingSource?.arguments.limit ??
                            25
                          )}
                          className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                        University / institution affiliation (optional)

                        <input
                          name="affiliation"
                          defaultValue={String(
                            editingSource?.arguments.affiliation ??
                            ""
                          )}
                          placeholder="University of Example"
                          className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                        />
                      </label>

                      {provider === "nih_reporter" && (
                        <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                          NIH fiscal years (optional, comma-separated)

                          <input
                            name="fiscal_years"
                            defaultValue={
                              Array.isArray(
                                editingSource?.arguments.fiscal_years
                              )
                                ? editingSource.arguments.fiscal_years.join(", ")
                                : ""
                            }
                            placeholder="2025, 2026"
                            className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                          />
                        </label>
                      )}

                      <label className="text-xs font-medium text-slate-700">
                        From date

                        <input
                          name="from_date"
                          type="date"
                          defaultValue={String(
                            editingSource?.arguments.from_date ??
                            ""
                          )}
                          className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-slate-700">
                        To date

                        <input
                          name="to_date"
                          type="date"
                          defaultValue={String(
                            editingSource?.arguments.to_date ??
                            ""
                          )}
                          className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                        />
                      </label>

                      <label className="text-xs font-medium text-slate-700">
                        Maximum results (25 max)

                        <input
                          required
                          type="number"
                          name="limit"
                          min={1}
                          max={25}
                          defaultValue={Number(
                            editingSource?.arguments.limit ??
                            25
                          )}
                          className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                        />
                      </label>
                    </>
                  )}
                </>
              )}

              <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                Terms / API documentation URL (optional)

                <input
                  name="terms_url"
                  type="url"
                  defaultValue={
                    editingSource?.terms_url ?? ""
                  }
                  placeholder="https://…"
                  className="mt-1 w-full rounded-lg border-slate-200 text-sm"
                />
              </label>

              <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-600 sm:col-span-2">
                <AlertTriangle
                  size={14}
                  className="mt-0.5 shrink-0 text-amber-700"
                />

                <span>
                  Official APIs are queried directly
                  by the worker using their public
                  endpoints. API Anything operations
                  use maxTier 1. No browser, login,
                  write operation, or arbitrary URL
                  is enabled.
                </span>
              </div>

              {errorMessage && (
                <p
                  role="alert"
                  className="text-xs text-red-700 sm:col-span-2"
                >
                  {errorMessage}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() =>
                    setSourceModalOpen(false)
                  }
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600"
                >
                  Cancel
                </button>

                <button
                  disabled={busy === "source"}
                  className="rounded-lg bg-[#087f78] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === "source"
                    ? "Saving…"
                    : editingSource
                      ? "Save changes"
                      : "Add source"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
