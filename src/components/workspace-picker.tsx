"use client";

import { useRouter } from "next/navigation";

type Workspace = { id: string; slug: string; name: string };

export function WorkspacePicker({
  workspaces,
  activeId,
}: {
  workspaces: Workspace[];
  activeId?: string;
}) {
  const router = useRouter();
  return <select
    id="workspace-picker"
    value={activeId ?? ""}
    onChange={(event) => router.push(`/?workspace=${encodeURIComponent(event.target.value)}`)}
    className="w-full rounded-xl border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-[var(--ink)] focus:border-[#087f78] focus:ring-[#087f78]"
  >
    {!workspaces.length && <option value="">No workspace access</option>}
    {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
  </select>;
}
