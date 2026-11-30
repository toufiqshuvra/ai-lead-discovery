import Link from "next/link";
import { Download, Filter, Plus, Search, Target, TrendingUp, Users } from "lucide-react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { LeadList } from "@/components/lead-list";
import { ResearchSearch } from "@/components/research-search";
import { isLeadStatus, type LeadRecord } from "@/lib/lead-domain";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Workspace = { id: string; slug: string; name: string };
const fmt = new Intl.NumberFormat("en");

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string; q?: string; status?: string; category?: string }>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: workspacesData }, { data: membershipsData }] = await Promise.all([
    supabase.from("workspaces").select("id,slug,name").order("name"),
    supabase.from("workspace_members").select("workspace_id,role").eq("user_id", user.id),
  ]);
  const workspaces = (workspacesData ?? []) as Workspace[];
  const { workspace: workspaceParam, q: searchParam, status: statusParam, category: categoryParam } = await searchParams;
  const workspace = workspaces.find((item) => item.id === workspaceParam) ?? workspaces[0];
  const role = membershipsData?.find((membership) => membership.workspace_id === workspace?.id)?.role ?? "viewer";

  if (!workspace) {
    return <AppShell userEmail={user.email ?? "Signed in"} workspaces={[]}>
      <div className="mx-auto max-w-xl rounded-3xl border border-[var(--line)] bg-white p-8 text-center sm:p-12">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#e7f5f1] text-[#087f78]"><Users size={24} /></div>
        <h1 className="mt-5 text-2xl font-semibold">Workspace access is required</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Your account is signed in, but an administrator has not granted access to InNeed Cloud or Translara yet. Ask an administrator to add your user ID to a workspace membership.</p>
        <p className="mt-5 rounded-xl bg-slate-50 p-3 text-left text-xs text-slate-600">Account: <strong>{user.email}</strong><br />User ID: <code>{user.id}</code></p>
      </div>
    </AppShell>;
  }

  let query = supabase.from("opportunities")
    .select("id,workspace_id,source_id,external_id,title,company,description,url,status,category_id,ai_relevance_score,ai_classification,ai_explanation,ai_summary,record_type,outreach_draft,research_metadata,discovered_at")
    .eq("workspace_id", workspace.id)
    .order("discovered_at", { ascending: false })
    .limit(100);
  if (statusParam && isLeadStatus(statusParam)) query = query.eq("status", statusParam);
  if (categoryParam) query = query.eq("category_id", categoryParam);

  const search = searchParam?.trim().slice(0, 120);
  let leadResult;
  if (search) {
    const base = () => supabase.from("opportunities")
      .select("id,workspace_id,source_id,external_id,title,company,description,url,status,category_id,ai_relevance_score,ai_classification,ai_explanation,ai_summary,record_type,outreach_draft,research_metadata,discovered_at")
      .eq("workspace_id", workspace.id)
      .order("discovered_at", { ascending: false })
      .limit(100);
    const results = await Promise.all([
      base().ilike("title", `%${search}%`),
      base().ilike("company", `%${search}%`),
      base().ilike("description", `%${search}%`),
    ]);
    const unique = new Map<string, LeadRecord>();
    for (const result of results) {
      for (const row of (result.data ?? []) as LeadRecord[]) {
        if ((!statusParam || !isLeadStatus(statusParam) || row.status === statusParam) && (!categoryParam || row.category_id === categoryParam)) unique.set(row.id, row);
      }
    }
    leadResult = { data: [...unique.values()].slice(0, 100), error: results.find((result) => result.error)?.error ?? null };
  } else {
    leadResult = await query;
  }
  const leads = (leadResult.data ?? []) as LeadRecord[];
  const [{ data: categoriesData }, { data: activityData }] = await Promise.all([
    supabase.from("categories").select("id,name").eq("workspace_id", workspace.id).eq("active", true).order("name"),
    supabase.from("activity_logs").select("id,event_type,created_at,details").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(5),
  ]);
  const leadIds = leads.map((lead) => lead.id);
  const { data: notesData } = leadIds.length
    ? await supabase.from("lead_notes").select("id,opportunity_id,author_id,body,created_at,updated_at").in("opportunity_id", leadIds).order("created_at", { ascending: false })
    : { data: [] };
  const notes = notesData ?? [];
  const total = leads.length;
  const highFit = leads.filter((lead) => (lead.ai_relevance_score ?? 0) >= 80).length;
  const hasDraft = leads.filter((lead) => Boolean(lead.outreach_draft)).length;
  const exportUrl = `/api/export?workspace=${workspace.id}${search ? `&q=${encodeURIComponent(search)}` : ""}${statusParam ? `&status=${encodeURIComponent(statusParam)}` : ""}${categoryParam ? `&category=${encodeURIComponent(categoryParam)}` : ""}`;

  return <AppShell userEmail={user.email ?? "Signed in"} workspaces={workspaces} activeWorkspace={workspace} activeRole={role}>
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><p className="text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">Opportunity pipeline</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Lead discovery</h1><p className="mt-2 text-sm text-[var(--muted)]">Research signals, qualify prospects, and keep every follow-up human.</p></div>
      <div className="flex flex-wrap gap-2">
        <a href={exportUrl} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-slate-300"><Download size={16} /> Export CSV</a>
        <Link href={`/sources?workspace=${workspace.id}`} className="inline-flex items-center gap-2 rounded-xl bg-[#087f78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#05635e]"><Plus size={16} /> Configure source</Link>
      </div>
    </div>
    {(role === "admin" || role === "analyst") && <ResearchSearch workspaceId={workspace.id} />}
    <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        { label: "Visible opportunities", value: fmt.format(total), icon: Users, tone: "text-[#087f78] bg-[#e7f5f1]" },
        { label: "High relevance", value: fmt.format(highFit), icon: Target, tone: "text-[#946d13] bg-[#fbf4df]" },
        { label: "Drafts to review", value: fmt.format(hasDraft), icon: TrendingUp, tone: "text-[#4c62a3] bg-[#edf0fb]" },
        { label: "Pipeline status", value: "Human-led", icon: Filter, tone: "text-[#72509d] bg-[#f2ecf8]" },
      ].map(({ label, value, icon: Icon, tone }) => <div key={label} className="rounded-2xl border border-[var(--line)] bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-medium text-[var(--muted)]">{label}</span><span className={`grid size-8 place-items-center rounded-lg ${tone}`}><Icon size={16} /></span></div><p className="mt-3 text-2xl font-semibold">{value}</p></div>)}
    </section>

    <div className="mb-4 flex flex-col justify-between gap-4 rounded-2xl border border-[var(--line)] bg-white p-4 sm:flex-row sm:items-center">
      <form className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
        <input type="hidden" name="workspace" value={workspace.id} />
        <label className="relative min-w-0 flex-1"><span className="sr-only">Search leads</span><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input name="q" defaultValue={search ?? ""} placeholder="Search title, organization, or details…" className="w-full rounded-xl border-slate-200 py-2.5 pl-9 pr-3 text-sm focus:border-[#087f78] focus:ring-[#087f78]" /></label>
        <select name="status" defaultValue={statusParam ?? ""} className="rounded-xl border-slate-200 py-2.5 text-sm focus:border-[#087f78] focus:ring-[#087f78]"><option value="">All statuses</option>{["new","qualified","contacted","in_progress","won","lost","archived"].map((item) => <option key={item} value={item}>{item.replaceAll("_"," ")}</option>)}</select>
        <select name="category" defaultValue={categoryParam ?? ""} className="rounded-xl border-slate-200 py-2.5 text-sm focus:border-[#087f78] focus:ring-[#087f78]"><option value="">All categories</option>{(categoriesData ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <button className="rounded-xl bg-[#123e43] px-4 py-2 text-sm font-semibold text-white">Filter</button>
      </form>
      <p className="whitespace-nowrap text-xs text-[var(--muted)]">Showing {leads.length} of up to 100</p>
    </div>

    {leadResult.error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">Could not load opportunities. Check the database migration and your workspace membership.</p>}
    <LeadList
      leads={leads}
      notes={notes}
      canEdit={role === "admin" || role === "analyst"}
      canManageAllNotes={role === "admin"}
      userId={user.id}
    />

    <section className="mt-8 rounded-2xl border border-[var(--line)] bg-white p-5">
      <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Recent workspace activity</h2><p className="mt-1 text-xs text-[var(--muted)]">Status changes, notes, and reviewed outreach edits</p></div><Link href={`/activity?workspace=${workspace.id}`} className="text-xs font-semibold text-[#087f78]">See all</Link></div>
      {(activityData ?? []).length ? <ul className="mt-4 divide-y divide-slate-100">{(activityData ?? []).map((item) => <li key={item.id} className="flex justify-between gap-3 py-3 text-xs"><span className="font-medium">{item.event_type.replaceAll("_", " ")}</span><time className="text-[var(--muted)]">{new Date(item.created_at).toLocaleString()}</time></li>)}</ul> : <p className="mt-4 text-xs text-[var(--muted)]">No activity yet. Lead actions will appear here.</p>}
    </section>
  </AppShell>;
}
