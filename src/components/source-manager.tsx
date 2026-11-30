"use client";

import { useState } from "react";
import { Clock3, Play, Plus, Radio, ShieldCheck } from "lucide-react";

type Source = { id: string; workspace_id: string; name: string; site: string; operation: string; arguments: Record<string, unknown>; enabled: boolean; terms_url: string | null };
type Schedule = { id: string; source_id: string; name: string; interval_minutes: number; enabled: boolean; next_run_at: string };
type Job = { id: string; source_id: string; status: string; created_at: string; result_class: string | null; result_reason: string | null; records_added: number };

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
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function submit(path: string, method: "POST" | "PATCH", body: unknown) {
    const response = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Request failed.");
    return result;
  }

  async function addSource(formData: FormData) {
    setNotice(""); setBusy("source");
    try {
      let args: unknown;
      try { args = JSON.parse(String(formData.get("arguments") || "{}")); }
      catch { throw new Error("Arguments must be valid JSON."); }
      if (!args || Array.isArray(args) || typeof args !== "object") throw new Error("Arguments must be a JSON object.");
      await submit("/api/sources", "POST", {
        workspace_id: workspaceId,
        name: formData.get("name"),
        site: formData.get("site"),
        operation: formData.get("operation"),
        arguments: args,
        category_id: null,
        terms_url: formData.get("terms_url") || null,
      });
      window.location.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not add source.");
    } finally { setBusy(null); }
  }

  async function addSchedule(formData: FormData) {
    setNotice(""); setBusy("schedule");
    try {
      await submit("/api/schedules", "POST", {
        workspace_id: workspaceId,
        source_id: formData.get("source_id"),
        name: formData.get("name"),
        interval_minutes: Number(formData.get("interval_minutes")),
      });
      window.location.reload();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not add schedule.");
    } finally { setBusy(null); }
  }

  async function updateEnabled(kind: "sources" | "schedules", id: string, enabled: boolean) {
    setNotice(""); setBusy(id);
    try { await submit(`/api/${kind}/${id}`, "PATCH", { enabled }); window.location.reload(); }
    catch (error) { setNotice(error instanceof Error ? error.message : "Could not update setting."); }
    finally { setBusy(null); }
  }

  async function queueResearch(source: Source) {
    setNotice(""); setBusy(source.id);
    try {
      await submit("/api/jobs", "POST", { workspace_id: workspaceId, source_id: source.id });
      setNotice(`Research queued for “${source.name}”. The worker will process it shortly.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not queue research."); }
    finally { setBusy(null); }
  }

  return <div className="space-y-7">
    {notice && <p role="status" className="rounded-xl bg-[#e7f5f1] p-3 text-sm text-[#05635e]">{notice}</p>}
    <section className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e7f5f1] text-[#087f78]"><Radio size={18} /></span><div><h2 className="font-semibold">API Anything sources</h2><p className="mt-1 text-xs leading-5 text-[var(--muted)]">Connect a site and operation already available to your worker. This configuration does not accept arbitrary URLs or credentials.</p></div></div>
      {sources.length ? <div className="mt-5 divide-y divide-slate-100">{sources.map((source) => <div key={source.id} className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{source.name}</p><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${source.enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{source.enabled ? "Enabled" : "Paused"}</span></div><p className="mt-1 text-xs text-[var(--muted)]"><code>{source.site}.{source.operation}</code> · args {JSON.stringify(source.arguments)}</p>{source.terms_url && <a className="mt-1 block text-xs text-[#087f78] underline" href={source.terms_url} target="_blank" rel="noreferrer">Source terms</a>}</div><div className="flex shrink-0 gap-2"><button disabled={!canEdit || !source.enabled || busy === source.id} onClick={() => queueResearch(source)} className="inline-flex items-center gap-2 rounded-lg bg-[#123e43] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><Play size={13} /> Run once</button><button disabled={!canEdit || busy === source.id} onClick={() => updateEnabled("sources", source.id, !source.enabled)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 disabled:opacity-40">{source.enabled ? "Disable" : "Enable"}</button></div></div>)}</div> : <p className="mt-5 rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-[var(--muted)]">No sources configured for this workspace.</p>}

      {canEdit && <form action={addSource} className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-600 sm:col-span-2">Add a read-only source</p>
        <input required name="name" placeholder="Source label" className="rounded-lg border-slate-200 text-sm" />
        <input required name="site" placeholder="API Anything site ID (e.g. hacker-news)" className="rounded-lg border-slate-200 text-sm" />
        <input required name="operation" placeholder="Documented operation (e.g. searchByDate)" className="rounded-lg border-slate-200 text-sm" />
        <input name="terms_url" type="url" placeholder="https://… source terms (optional)" className="rounded-lg border-slate-200 text-sm" />
        <textarea name="arguments" rows={3} defaultValue={'{"query":"cloud migration"}'} aria-label="JSON argument template" className="rounded-lg border-slate-200 font-mono text-xs sm:col-span-2" />
        <p className="text-[11px] leading-5 text-[var(--muted)] sm:col-span-2">Operations must be installed/configured on the worker. Calls use maxTier 1 (plain HTTP); browser access, logins, and writes are disabled.</p>
        <button disabled={busy === "source"} className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#087f78] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2"><Plus size={15} /> Add source</button>
      </form>}
    </section>

    <section className="grid gap-6 xl:grid-cols-[.85fr_1.15fr]">
      <div className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-[#f1eef9] text-[#72509d]"><Clock3 size={18} /></span><div><h2 className="font-semibold">Scheduled research</h2><p className="mt-1 text-xs text-[var(--muted)]">The worker creates due jobs safely.</p></div></div>
        {schedules.length ? <div className="mt-4 space-y-3">{schedules.map((schedule) => <div key={schedule.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{schedule.name}</p><p className="mt-1 text-xs text-[var(--muted)]">Every {schedule.interval_minutes} min · next {new Date(schedule.next_run_at).toLocaleString()}</p></div><button disabled={!canEdit || busy === schedule.id} onClick={() => updateEnabled("schedules", schedule.id, !schedule.enabled)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold disabled:opacity-40">{schedule.enabled ? "Pause" : "Enable"}</button></div>)}</div> : <p className="mt-4 text-xs text-[var(--muted)]">No schedules yet.</p>}
        {canEdit && sources.some((source) => source.enabled) && <form action={addSchedule} className="mt-4 grid gap-2 border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold">Create a schedule</p>
          <input required name="name" placeholder="Schedule name" className="rounded-lg border-slate-200 text-sm" />
          <select required name="source_id" className="rounded-lg border-slate-200 text-sm">{sources.filter((source) => source.enabled).map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}</select>
          <label className="text-xs text-slate-600">Run interval (minutes)<input required type="number" min={15} max={525600} defaultValue={1440} name="interval_minutes" className="mt-1 w-full rounded-lg border-slate-200 text-sm" /></label>
          <button disabled={busy === "schedule"} className="rounded-lg bg-[#087f78] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Add schedule</button>
        </form>}
      </div>
      <div className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-[#fbf4df] text-[#946d13]"><ShieldCheck size={18} /></span><div><h2 className="font-semibold">Research job history</h2><p className="mt-1 text-xs text-[var(--muted)]">Blocked or rate-limited outcomes are recorded as-is.</p></div></div>
        {jobs.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[490px] text-left text-xs"><thead className="text-[10px] uppercase tracking-wide text-[var(--muted)]"><tr><th className="pb-2">Created</th><th className="pb-2">Source</th><th className="pb-2">Result</th><th className="pb-2 text-right">Added</th></tr></thead><tbody className="divide-y divide-slate-100">{jobs.map((job) => <tr key={job.id}><td className="py-3">{new Date(job.created_at).toLocaleString()}</td><td className="py-3">{sources.find((source) => source.id === job.source_id)?.name ?? "Source"}</td><td className="py-3"><span className="font-semibold">{job.status}</span>{job.result_class && <span className="text-slate-500"> · {job.result_class}</span>}{job.result_reason && <span title={job.result_reason} className="ml-1 inline-block max-w-[130px] truncate align-bottom text-slate-400">{job.result_reason}</span>}</td><td className="py-3 text-right">{job.records_added}</td></tr>)}</tbody></table></div> : <p className="mt-5 rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-[var(--muted)]">No research jobs have run.</p>}
      </div>
    </section>
  </div>;
}
