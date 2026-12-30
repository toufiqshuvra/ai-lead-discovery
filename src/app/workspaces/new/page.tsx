import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { WorkspaceCreateForm } from "@/components/workspace-management";
import { createClient, getSessionUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function NewWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string }>;
}) {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect("/login");

  const [{ data: workspaces }, { data: memberships }] = await Promise.all([
    supabase.from("workspaces").select("id,slug,name").order("name"),
    supabase.from("workspace_members").select("workspace_id,role").eq("user_id", user.id),
  ]);
  const { workspace: wanted } = await searchParams;
  const activeWorkspace = workspaces?.find((item) => item.id === wanted) ?? workspaces?.[0];
  const activeRole = memberships?.find((item) => item.workspace_id === activeWorkspace?.id)?.role;

  return <AppShell
    userEmail={user.email ?? "Signed in"}
    workspaces={workspaces ?? []}
    activeWorkspace={activeWorkspace}
    activeRole={activeRole}
    activePath="/workspaces/new"
  >
    <div className="mb-7">
      <p className="text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">Workspace administration</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Create a workspace</h1>
      <p className="mt-2 max-w-2xl text-sm text-[var(--muted)]">Create a separate research environment for a team or business unit. Your account becomes its first administrator.</p>
    </div>
    <WorkspaceCreateForm />
  </AppShell>;
}
