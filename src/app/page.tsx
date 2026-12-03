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
const PAGE_SIZES = [10, 25, 50, 100] as const;
const HIGH_RELEVANCE_SCORE = 80;
const leadFields = "id,workspace_id,source_id,external_id,title,company,description,url,status,category_id,ai_relevance_score,ai_classification,ai_explanation,ai_summary,record_type,outreach_draft,research_metadata,discovered_at";
type DashboardFocus = "high-relevance" | "drafts-to-review";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string; q?: string; status?: string; category?: string; focus?: string; page?: string; pageSize?: string }>;
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: workspacesData }, { data: membershipsData }] = await Promise.all([
    supabase.from("workspaces").select("id,slug,name").order("name"),
    supabase.from("workspace_members").select("workspace_id,role").eq("user_id", user.id),
  ]);
  const workspaces = (workspacesData ?? []) as Workspace[];
  const { workspace: workspaceParam, q: searchParam, status: statusParam, category: categoryParam, focus: focusParam, page: pageParam, pageSize: pageSizeParam } = await searchParams;
  const focus: DashboardFocus | null = focusParam === "high-relevance" || focusParam === "drafts-to-review" ? focusParam : null;
  const workspace = workspaces.find((item) => item.id === workspaceParam) ?? workspaces[0];
  const role = membershipsData?.find((membership) => membership.workspace_id === workspace?.id)?.role ?? "viewer";
  const pageSize = PAGE_SIZES.find((size) => size === Number(pageSizeParam)) ?? 10;
  const requestedPage = Number.isSafeInteger(Number(pageParam)) && Number(pageParam) > 0 ? Number(pageParam) : 1;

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

  const search = searchParam?.trim().slice(0, 120);
  const buildQuery = () => {
    let query = supabase.from("opportunities")
      .select(leadFields, { count: "exact" })
      .eq("workspace_id", workspace.id)
      .order("discovered_at", { ascending: false })
      .order("id", { ascending: true });
    if (statusParam && isLeadStatus(statusParam)) query = query.eq("status", statusParam);
    if (categoryParam) query = query.eq("category_id", categoryParam);
    if (focus === "high-relevance") query = query.gte("ai_relevance_score", HIGH_RELEVANCE_SCORE);
    if (focus === "drafts-to-review") query = query.not("outreach_draft", "is", null).neq("outreach_draft", "");
    if (search) {
      const escapedSearch = search.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
      query = query.or(["title", "company", "description"].map((field) => `${field}.ilike."%${escapedSearch}%"`).join(","));
    }
    return query;
  };
  let page = requestedPage;
  let leadResult = await buildQuery().range((page - 1) * pageSize, page * pageSize - 1);
  const total = leadResult.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (page > pageCount) {
    page = pageCount;
    leadResult = await buildQuery().range((page - 1) * pageSize, page * pageSize - 1);
  }
  const leads = (leadResult.data ?? []) as LeadRecord[];
  const [categoriesResult, activityResult, highRelevanceResult, draftReviewResult] = await Promise.all([
    supabase.from("categories").select("id,name").eq("workspace_id", workspace.id).eq("active", true).order("name"),
    supabase.from("activity_logs").select("id,event_type,created_at,details").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(5),
    supabase.from("opportunities").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).gte("ai_relevance_score", HIGH_RELEVANCE_SCORE),
    supabase.from("opportunities").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).not("outreach_draft", "is", null).neq("outreach_draft", ""),
  ]);
  const categoriesData = categoriesResult.data;
  const activityData = activityResult.data;
  const highFit = highRelevanceResult.count ?? 0;
  const hasDraft = draftReviewResult.count ?? 0;
  const leadIds = leads.map((lead) => lead.id);
  const { data: notesData } = leadIds.length
    ? await supabase.from("lead_notes").select("id,opportunity_id,author_id,body,created_at,updated_at").in("opportunity_id", leadIds).order("created_at", { ascending: false })
    : { data: [] };
  const notes = notesData ?? [];
  const filterHref = (nextFocus: DashboardFocus | null, resetFilters = false) => {
    const params = new URLSearchParams({ workspace: workspace.id, page: "1", pageSize: String(pageSize) });
    if (!resetFilters) {
      if (search) params.set("q", search);
      if (statusParam) params.set("status", statusParam);
      if (categoryParam) params.set("category", categoryParam);
    }
    if (nextFocus) params.set("focus", nextFocus);
    return `/?${params.toString()}`;
  };
  const exportUrl = `/api/export?workspace=${workspace.id}${search ? `&q=${encodeURIComponent(search)}` : ""}${statusParam ? `&status=${encodeURIComponent(statusParam)}` : ""}${categoryParam ? `&category=${encodeURIComponent(categoryParam)}` : ""}`;
  const pageHref = (nextPage: number) => {
    const params = new URLSearchParams({ workspace: workspace.id, page: String(nextPage), pageSize: String(pageSize) });
    if (search) params.set("q", search);
    if (statusParam) params.set("status", statusParam);
    if (categoryParam) params.set("category", categoryParam);
    if (focus) params.set("focus", focus);
    return `/?${params.toString()}`;
  };
  const firstShown = total ? (page - 1) * pageSize + 1 : 0;
  const lastShown = Math.min(page * pageSize, total);
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) =>
    Math.max(1, Math.min(page - 2, pageCount - 4)) + index,
  );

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
        { label: "Visible opportunities", value: fmt.format(total), icon: Users, tone: "text-[#087f78] bg-[#e7f5f1]", href: filterHref(null, true), active: focus === null && !search && !statusParam && !categoryParam },
        { label: "High relevance", value: fmt.format(highFit), icon: Target, tone: "text-[#946d13] bg-[#fbf4df]", href: filterHref(focus === "high-relevance" ? null : "high-relevance"), active: focus === "high-relevance" },
        { label: "Drafts to review", value: fmt.format(hasDraft), icon: TrendingUp, tone: "text-[#4c62a3] bg-[#edf0fb]", href: filterHref(focus === "drafts-to-review" ? null : "drafts-to-review"), active: focus === "drafts-to-review" },
        { label: "Pipeline status", value: "Human-led", icon: Filter, tone: "text-[#72509d] bg-[#f2ecf8]" },
      ].map(({ label, value, icon: Icon, tone, href, active }) => {
        const content = <><div className="flex items-center justify-between"><span className="text-xs font-medium text-[var(--muted)]">{label}</span><span className={`grid size-8 place-items-center rounded-lg ${tone}`}><Icon size={16} /></span></div><p className="mt-3 text-2xl font-semibold">{value}</p></>;
        const className = `rounded-2xl border p-4 ${active ? "border-[#087f78] bg-[#f6faf9] ring-1 ring-[#087f78]" : "border-[var(--line)] bg-white"} ${href ? "text-left transition-colors hover:border-[#087f78]" : ""}`;
        return href
          ? <Link key={label} href={href} aria-current={active ? "true" : undefined} className={className}>{content}</Link>
          : <div key={label} className={className}>{content}</div>;
      })}
    </section>

    <div className="mb-4 flex flex-col justify-between gap-4 rounded-2xl border border-[var(--line)] bg-white p-4 sm:flex-row sm:items-center">
      <form className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
        <input type="hidden" name="workspace" value={workspace.id} />
        <input type="hidden" name="pageSize" value={pageSize} />
        {focus && <input type="hidden" name="focus" value={focus} />}
        <label className="relative min-w-0 flex-1"><span className="sr-only">Search leads</span><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input name="q" defaultValue={search ?? ""} placeholder="Search title, organization, or details…" className="w-full rounded-xl border-slate-200 py-2.5 pl-9 pr-3 text-sm focus:border-[#087f78] focus:ring-[#087f78]" /></label>
        <select name="status" defaultValue={statusParam ?? ""} className="rounded-xl border-slate-200 py-2.5 text-sm focus:border-[#087f78] focus:ring-[#087f78]"><option value="">All statuses</option>{["new","qualified","contacted","in_progress","won","lost","archived"].map((item) => <option key={item} value={item}>{item.replaceAll("_"," ")}</option>)}</select>
        <select name="category" defaultValue={categoryParam ?? ""} className="rounded-xl border-slate-200 py-2.5 text-sm focus:border-[#087f78] focus:ring-[#087f78]"><option value="">All categories</option>{(categoriesData ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <button className="rounded-xl bg-[#123e43] px-4 py-2 text-sm font-semibold text-white">Filter</button>
      </form>
      <p className="whitespace-nowrap text-xs text-[var(--muted)]">{fmt.format(total)} total opportunities</p>
    </div>

    {(leadResult.error || highRelevanceResult.error || draftReviewResult.error) && <p role="alert" className="mb-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">Could not load opportunities or workspace totals. Check the database migration and your workspace membership.</p>}
    <LeadList
      leads={leads}
      notes={notes}
      canEdit={role === "admin" || role === "analyst"}
      canManageAllNotes={role === "admin"}
      userId={user.id}
    />

    <div className="mt-5 flex flex-col items-center justify-between gap-3 sm:flex-row">
      <p className="text-xs text-[var(--muted)]">Showing {fmt.format(firstShown)}–{fmt.format(lastShown)} of {fmt.format(total)}</p>
      <div className="flex flex-wrap items-center justify-center gap-1">
        <form action="/" className="mr-2 flex items-center gap-2">
          <input type="hidden" name="workspace" value={workspace.id} />
          {search && <input type="hidden" name="q" value={search} />}
          {statusParam && <input type="hidden" name="status" value={statusParam} />}
          {categoryParam && <input type="hidden" name="category" value={categoryParam} />}
          {focus && <input type="hidden" name="focus" value={focus} />}
          <label htmlFor="page-size" className="text-xs text-[var(--muted)]">Rows</label>
          <select id="page-size" name="pageSize" defaultValue={pageSize} className="rounded-lg border-slate-200 py-1.5 text-xs">
            {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
          <button className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Apply</button>
        </form>
        {page > 1
          ? <Link href={pageHref(page - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Previous</Link>
          : <span aria-disabled="true" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-400">Previous</span>}
        {pageNumbers.map((pageNumber) => <Link key={pageNumber} href={pageHref(pageNumber)} aria-current={pageNumber === page ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${pageNumber === page ? "bg-[#087f78] text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{pageNumber}</Link>)}
        {page < pageCount
          ? <Link href={pageHref(page + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Next</Link>
          : <span aria-disabled="true" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-400">Next</span>}
      </div>
    </div>

    <section className="mt-8 rounded-2xl border border-[var(--line)] bg-white p-5">
      <div className="flex items-center justify-between"><div><h2 className="text-sm font-semibold">Recent workspace activity</h2><p className="mt-1 text-xs text-[var(--muted)]">Status changes, notes, and reviewed outreach edits</p></div><Link href={`/activity?workspace=${workspace.id}`} className="text-xs font-semibold text-[#087f78]">See all</Link></div>
      {(activityData ?? []).length ? <ul className="mt-4 divide-y divide-slate-100">{(activityData ?? []).map((item) => <li key={item.id} className="flex justify-between gap-3 py-3 text-xs"><span className="font-medium">{item.event_type.replaceAll("_", " ")}</span><time className="text-[var(--muted)]">{new Date(item.created_at).toLocaleString()}</time></li>)}</ul> : <p className="mt-4 text-xs text-[var(--muted)]">No activity yet. Lead actions will appear here.</p>}
    </section>
  </AppShell>;
}
