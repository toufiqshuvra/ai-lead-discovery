"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

type Workspace = { id: string; slug: string; name: string };
const CREATE_WORKSPACE = "__create_workspace__";

export function WorkspacePicker({
  workspaces,
  activeId,
}: {
  workspaces: Workspace[];
  activeId?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  function switchWorkspace(workspaceId: string) {
    if (workspaceId === CREATE_WORKSPACE) {
      const params = new URLSearchParams(searchParams.toString());
      router.push(`/workspaces/new${params.size ? `?${params.toString()}` : ""}`);
      return;
    }
    if (/^\/workspaces\/[^/]+\/settings$/.test(pathname)) {
      router.push(`/workspaces/${workspaceId}/settings?workspace=${workspaceId}`);
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set("workspace", workspaceId);
    router.push(`${pathname}?${params.toString()}`);
  }
  return <select
    id="workspace-picker"
    value={activeId ?? ""}
    onChange={(event) => switchWorkspace(event.target.value)}
    className="w-full rounded-xl border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-[var(--ink)] focus:border-[#087f78] focus:ring-[#087f78]"
  >
    {!workspaces.length && <option value="">No workspace access</option>}
    {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
    <option value={CREATE_WORKSPACE}>+ Create workspace…</option>
  </select>;
}
