
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { SourceManager } from "@/components/source-manager";
import {
  createClient,
  getSessionUser,
} from "@/lib/supabase/server";
import { toPublicJob } from "@/lib/job-status";

export const dynamic = "force-dynamic";

export default async function SourcesPage({
  searchParams,
}: {
  searchParams: Promise<{
    workspace?: string;
  }>;
}) {
  const supabase = await createClient();

  // Verify authenticated user.
  const user = await getSessionUser(supabase);

  if (!user) {
    redirect("/login");
  }

  // Load available workspaces and user memberships.
  const [
    { data: workspacesData },
    { data: membershipData },
  ] = await Promise.all([
    supabase
      .from("workspaces")
      .select("id,slug,name")
      .order("name"),

    supabase
      .from("workspace_members")
      .select("workspace_id,role")
      .eq("user_id", user.id),
  ]);

  const workspaces = workspacesData ?? [];

  const { workspace: wanted } = await searchParams;

  const workspace =
    workspaces.find(
      (item) => item.id === wanted
    ) ?? workspaces[0];

  if (!workspace) {
    redirect("/");
  }

  // Determine workspace permissions.
  const role = membershipData?.find(
    (item) =>
      item.workspace_id === workspace.id
  )?.role;

  const canEdit =
    role === "admin" || role === "analyst";

  // Fetch active sources, schedules and research history.
  const [
    { data: sourceRows, error: sourceError },
    { data: scheduleRows },
    { data: jobRows },
  ] = await Promise.all([
    supabase
      .from("sources")
      .select(
        "id,workspace_id,name,site,operation,arguments,provider,enabled,archived_at,terms_url"
      )
      .eq("workspace_id", workspace.id)
      .is("archived_at", null)
      .order("created_at", {
        ascending: false,
      }),

    supabase
      .from("schedules")
      .select(
        "id,source_id,name,interval_minutes,enabled,next_run_at"
      )
      .eq("workspace_id", workspace.id)
      .order("next_run_at"),

    supabase
      .from("research_jobs")
      .select(
        "id,source_id,search_query,status,created_at,result_class,result_reason,records_added,records_found,error_message,attempts,max_attempts"
      )
      .eq("workspace_id", workspace.id)
      .order("created_at", {
        ascending: false,
      })
      .limit(20),
  ]);

  return (
    <AppShell
      userEmail={user.email ?? "Signed in"}
      workspaces={workspaces}
      activeWorkspace={workspace}
      activeRole={role}
      activePath="/sources"
    >
      {/* Page header */}
      <div className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">
          Collection controls
        </p>

        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Sources & schedules
        </h1>

        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Manage research sources, run one-off research,
          configure recurring schedules, and monitor
          research activity. All collection operations
          are read-only.
        </p>
      </div>

      {/* Source loading error */}
      {sourceError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          Unable to load research sources.
          Please refresh the page and try again.
        </div>
      ) : (
        <SourceManager
          workspaceId={workspace.id}
          sources={sourceRows ?? []}
          schedules={scheduleRows ?? []}
          jobs={(jobRows ?? []).map(toPublicJob)}
          canEdit={canEdit}
        />
      )}
    </AppShell>
  );
}
