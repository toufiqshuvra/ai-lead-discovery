import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { WorkspaceSettings } from "@/components/workspace-management";
import { createClient, getSessionUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function WorkspaceSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect("/login");

  const { id } = await params;
  const [{ data: workspaces }, { data: memberships }, { data: workspace }] = await Promise.all([
    supabase.from("workspaces").select("id,slug,name").order("name"),
    supabase.from("workspace_members").select("workspace_id,role").eq("user_id", user.id),
    supabase.from("workspaces")
      .select("id,slug,name,description,ai_classification_criteria")
      .eq("id", id)
      .is("archived_at", null)
      .maybeSingle(),
  ]);
  if (!workspace) notFound();

  const role = memberships?.find((membership) => membership.workspace_id === workspace.id)?.role;
  if (role !== "admin") notFound();

  const [{ data: categories, error: categoryError }, { data: members, error: memberError }] = await Promise.all([
    supabase.from("categories")
      .select("id,name,description,keywords,active")
      .eq("workspace_id", workspace.id)
      .order("name"),
    supabase.rpc("list_workspace_members", { p_workspace_id: workspace.id }),
  ]);
  if (categoryError || memberError) throw new Error("Unable to load workspace administration data.");

  return <AppShell
    userEmail={user.email ?? "Signed in"}
    workspaces={workspaces ?? []}
    activeWorkspace={workspace}
    activeRole={role}
    activePath={`/workspaces/${workspace.id}/settings`}
  >
    <div className="mb-7">
      <p className="text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">Workspace administration</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{workspace.name} settings</h1>
      <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">Manage workspace identity, classification taxonomy, research criteria, and member permissions.</p>
    </div>
    <WorkspaceSettings workspace={workspace} categories={categories ?? []} members={members ?? []} />
  </AppShell>;
}
