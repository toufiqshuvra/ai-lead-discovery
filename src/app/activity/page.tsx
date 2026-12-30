import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { createClient, getSessionUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const label = (type: string) => type.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect("/login");
  const [{ data: workspacesData }, { data: memberships }] = await Promise.all([
    supabase.from("workspaces").select("id,slug,name").order("name"),
    supabase.from("workspace_members").select("workspace_id,role").eq("user_id", user.id),
  ]);
  const workspaces = workspacesData ?? [];
  const { workspace: wanted } = await searchParams;
  const workspace = workspaces.find((item) => item.id === wanted) ?? workspaces[0];
  if (!workspace) redirect("/");
  const { data: events } = await supabase.from("activity_logs")
    .select("id,opportunity_id,actor_id,event_type,details,created_at")
    .eq("workspace_id", workspace.id)
    .order("created_at", { ascending: false })
    .limit(200);
  const role = memberships?.find((item) => item.workspace_id === workspace.id)?.role;

  return <AppShell userEmail={user.email ?? "Signed in"} workspaces={workspaces} activeWorkspace={workspace} activeRole={role} activePath="/activity">
    <div className="mb-7"><p className="text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">Audit trail</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Workspace activity</h1><p className="mt-2 text-sm text-[var(--muted)]">A chronological record of lead status, notes, and outreach draft edits.</p></div>
    <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
      {(events ?? []).length ? <ul className="divide-y divide-slate-100">{(events ?? []).map((event) => {
        const details = event.details as Record<string, unknown>;
        return <li key={event.id} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
          <div className="flex gap-3"><span className="mt-1 size-2 shrink-0 rounded-full bg-[#087f78]" /><div><p className="text-sm font-semibold">{label(event.event_type)}</p><p className="mt-1 text-xs leading-5 text-[var(--muted)]">{event.event_type === "status_changed" ? `Status changed from ${String(details.from ?? "unknown")} to ${String(details.to ?? "unknown")}.` : event.event_type === "outreach_draft_edited" ? "An outreach draft was edited. Review remains required before any contact." : event.event_type === "note_added" ? "A private lead note was added." : "Workspace event recorded."}</p><p className="mt-2 text-[10px] text-slate-400">{event.actor_id ? `User ${event.actor_id}` : "System / worker"}{event.opportunity_id ? ` · Lead ${event.opportunity_id}` : ""}</p></div></div>
          <time className="shrink-0 text-xs text-[var(--muted)]">{new Date(event.created_at).toLocaleString()}</time>
        </li>;
      })}</ul> : <div className="px-6 py-16 text-center"><h2 className="font-semibold">No activity recorded</h2><p className="mt-2 text-sm text-[var(--muted)]">Updates to this workspace will be logged here.</p></div>}
    </div>
    {role === "viewer" && <p className="mt-4 text-xs text-[var(--muted)]">You have viewer access. Ask a workspace admin for analyst access to modify leads.</p>}
  </AppShell>;
}
