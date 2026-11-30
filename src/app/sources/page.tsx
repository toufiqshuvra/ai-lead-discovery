import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SourceManager } from "@/components/source-manager";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SourcesPage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: workspacesData }, { data: membershipData }] = await Promise.all([
    supabase.from("workspaces").select("id,slug,name").order("name"),
    supabase.from("workspace_members").select("workspace_id,role").eq("user_id", user.id),
  ]);
  const workspaces = workspacesData ?? [];
  const { workspace: wanted } = await searchParams;
  const workspace = workspaces.find((item) => item.id === wanted) ?? workspaces[0];
  if (!workspace) redirect("/");
  const role = membershipData?.find((item) => item.workspace_id === workspace.id)?.role;
  const [{ data: sourceRows }, { data: scheduleRows }, { data: jobRows }] = await Promise.all([
    supabase.from("sources").select("id,workspace_id,name,site,operation,arguments,enabled,terms_url").eq("workspace_id", workspace.id).order("created_at", { ascending: false }),
    supabase.from("schedules").select("id,source_id,name,interval_minutes,enabled,next_run_at").eq("workspace_id", workspace.id).order("next_run_at"),
    supabase.from("research_jobs").select("id,source_id,status,created_at,result_class,result_reason,records_added").eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(20),
  ]);
  return <AppShell userEmail={user.email ?? "Signed in"} workspaces={workspaces} activeWorkspace={workspace} activePath="/sources">
    <div className="mb-7"><p className="text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">Collection controls</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Sources & schedules</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">Configure documented API Anything reads, queue one-off research, and set recurring jobs. The worker never uses browser access or writes.</p></div>
    <SourceManager workspaceId={workspace.id} sources={sourceRows ?? []} schedules={scheduleRows ?? []} jobs={jobRows ?? []} canEdit={role === "admin" || role === "analyst"} />
  </AppShell>;
}
