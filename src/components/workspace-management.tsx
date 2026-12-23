"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Check, Pencil, Plus, UserMinus, X } from "lucide-react";
import { authenticatedFetch } from "@/lib/supabase/browser";

type Workspace = {
  id: string;
  name: string;
  description: string;
  ai_classification_criteria: string;
};
type Category = {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  active: boolean;
};
type Member = { user_id: string; email: string | null; role: "admin" | "analyst" | "viewer"; joined_at: string };

const fieldClass = "mt-1 w-full rounded-xl border-slate-200 px-3 py-2.5 text-sm focus:border-[#087f78] focus:ring-[#087f78]";
const buttonClass = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#087f78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#05635e] disabled:opacity-60";

async function requestJson(path: string, method: "POST" | "PATCH" | "DELETE", body: unknown) {
  const response = await authenticatedFetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = result && typeof result === "object" && "error" in result && typeof result.error === "string"
      ? result.error
      : "The request could not be completed.";
    throw new Error(message);
  }
  return result;
}

export function WorkspaceCreateForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function createWorkspace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const workspace = await requestJson("/api/workspaces", "POST", {
        name: form.get("name"),
        description: form.get("description"),
      }) as { id: string };
      router.push(`/workspaces/${workspace.id}/settings?workspace=${workspace.id}`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create workspace.");
      setBusy(false);
    }
  }

  return <form onSubmit={createWorkspace} className="max-w-2xl space-y-5 rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-7">
    <div>
      <label htmlFor="workspace-name" className="text-sm font-semibold">Workspace name</label>
      <input id="workspace-name" name="name" required minLength={2} maxLength={100} className={fieldClass} placeholder="Research Operations" />
    </div>
    <div>
      <label htmlFor="workspace-description" className="text-sm font-semibold">Description <span className="font-normal text-[var(--muted)]">(optional)</span></label>
      <textarea id="workspace-description" name="description" rows={3} maxLength={2000} className={fieldClass} placeholder="What this workspace researches and manages." />
    </div>
    <p className="rounded-xl bg-[#f2f8f6] p-3 text-xs leading-5 text-[var(--muted)]">
      You will be added as this workspace&apos;s first administrator. Add team members and configure research criteria after creation.
    </p>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className={buttonClass} disabled={busy}>{busy ? "Creating…" : "Create workspace"}</button>
  </form>;
}

export function WorkspaceSettings({ workspace, categories, members }: {
  workspace: Workspace;
  categories: Category[];
  members: Member[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [editingCategory, setEditingCategory] = useState<string | null>(null);

  function showError(reason: unknown) {
    setNotice("");
    setError(reason instanceof Error ? reason.message : "The request could not be completed.");
  }

  async function saveWorkspace(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy("workspace");
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}`, "PATCH", {
        name: form.get("name"),
        description: form.get("description"),
        ai_classification_criteria: form.get("ai_classification_criteria"),
      });
      setNotice("Workspace settings saved.");
      router.refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy("");
    }
  }

  async function addCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy("category");
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/categories`, "POST", {
        name: form.get("name"),
        description: form.get("description"),
        keywords: String(form.get("keywords") ?? "").split(",").map((word) => word.trim()).filter(Boolean),
        active: true,
      });
      formElement.reset();
      setNotice("Research category added.");
      router.refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy("");
    }
  }

  async function updateCategory(event: React.FormEvent<HTMLFormElement>, category: Category) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(`category-${category.id}`);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/categories/${category.id}`, "PATCH", {
        name: form.get("name"),
        description: form.get("description"),
        keywords: String(form.get("keywords") ?? "").split(",").map((word) => word.trim()).filter(Boolean),
      });
      setEditingCategory(null);
      setNotice("Research category updated.");
      router.refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy("");
    }
  }

  async function toggleCategory(category: Category) {
    setBusy(`category-${category.id}`);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/categories/${category.id}`, "PATCH", { active: !category.active });
      setNotice(category.active ? "Category archived. Existing leads are preserved." : "Category reactivated.");
      router.refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy("");
    }
  }

  async function addMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy("member");
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/members`, "POST", {
        email: form.get("email"),
        role: form.get("role"),
        all_workspaces: form.get("all_workspaces") === "on",
      });
      formElement.reset();
      setNotice("Workspace member access added.");
      router.refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy("");
    }
  }

  async function changeRole(member: Member, role: string) {
    setBusy(`member-${member.user_id}`);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/members`, "PATCH", { user_id: member.user_id, role });
      setNotice(`Role updated for ${member.email ?? member.user_id}.`);
      router.refresh();
    } catch (reason) {
      showError(reason);
      router.refresh();
    } finally {
      setBusy("");
    }
  }

  async function removeMember(member: Member) {
    if (!window.confirm(`Remove ${member.email ?? member.user_id} from ${workspace.name}?`)) return;
    setBusy(`member-${member.user_id}`);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/members`, "DELETE", { user_id: member.user_id });
      setNotice("Workspace member removed.");
      router.refresh();
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy("");
    }
  }

  async function archiveWorkspace() {
    if (!window.confirm(`Archive “${workspace.name}”? Members will lose access, but its data will be retained.`)) return;
    setBusy("archive");
    setError("");
    try {
      await requestJson(`/api/workspaces/${workspace.id}/archive`, "POST", {});
      router.replace("/");
      router.refresh();
    } catch (reason) {
      showError(reason);
      setBusy("");
    }
  }

  return <div className="space-y-7">
    {(error || notice) && <div role={error ? "alert" : "status"} className={`rounded-xl border p-3 text-sm ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}

    <section className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-7">
      <div className="mb-5"><h2 className="text-lg font-semibold">Workspace profile</h2><p className="mt-1 text-sm text-[var(--muted)]">Update the name, description, and organization-specific AI classification instructions.</p></div>
      <form onSubmit={saveWorkspace} className="space-y-4">
        <div><label htmlFor="settings-name" className="text-sm font-semibold">Name</label><input id="settings-name" name="name" required minLength={2} maxLength={100} defaultValue={workspace.name} className={fieldClass} /></div>
        <div><label htmlFor="settings-description" className="text-sm font-semibold">Description</label><textarea id="settings-description" name="description" rows={3} maxLength={2000} defaultValue={workspace.description} className={fieldClass} /></div>
        <div><label htmlFor="ai-criteria" className="text-sm font-semibold">AI classification criteria</label><textarea id="ai-criteria" name="ai_classification_criteria" rows={6} maxLength={20000} defaultValue={workspace.ai_classification_criteria} className={fieldClass} placeholder="Describe relevance signals, exclusions, scoring priorities, and evidence standards." /><p className="mt-1 text-xs text-[var(--muted)]">These instructions are workspace-specific and applied during lead classification. Do not enter secrets or personal data.</p></div>
        <button className={buttonClass} disabled={busy === "workspace"}>{busy === "workspace" ? "Saving…" : "Save workspace settings"}</button>
      </form>
    </section>

    <section className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-7">
      <div className="mb-5"><h2 className="text-lg font-semibold">Research taxonomy</h2><p className="mt-1 text-sm text-[var(--muted)]">Categories and keyword signals belong only to this workspace. Deactivating a category keeps existing lead associations.</p></div>
      <form onSubmit={addCategory} className="mb-6 grid gap-3 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
        <div><label htmlFor="category-name" className="text-xs font-semibold">Category name</label><input id="category-name" name="name" required minLength={2} maxLength={120} className={fieldClass} placeholder="Research translation" /></div>
        <div><label htmlFor="category-keywords" className="text-xs font-semibold">Keywords (comma-separated)</label><input id="category-keywords" name="keywords" className={fieldClass} placeholder="knowledge translation, implementation" /></div>
        <div className="md:col-span-2"><label htmlFor="category-description" className="text-xs font-semibold">Description</label><input id="category-description" name="description" maxLength={2000} className={fieldClass} placeholder="Signals that qualify for this category." /></div>
        <div className="md:col-span-2"><button className={buttonClass} disabled={busy === "category"}><Plus size={16} /> Add category</button></div>
      </form>
      <ul className="divide-y divide-slate-100">
        {categories.map((category) => <li key={category.id} className="py-4">
          {editingCategory === category.id ? <form onSubmit={(event) => updateCategory(event, category)} className="space-y-3 rounded-xl bg-slate-50 p-4">
            <label className="block text-xs font-semibold">Category name<input name="name" required minLength={2} maxLength={120} defaultValue={category.name} className={fieldClass} /></label>
            <label className="block text-xs font-semibold">Description<input name="description" maxLength={2000} defaultValue={category.description} className={fieldClass} /></label>
            <label className="block text-xs font-semibold">Keywords (comma-separated)<input name="keywords" defaultValue={category.keywords.join(", ")} className={fieldClass} /></label>
            <div className="flex gap-2"><button disabled={busy === `category-${category.id}`} className={buttonClass}><Check size={15} /> Save</button><button type="button" onClick={() => setEditingCategory(null)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm"><X size={15} /></button></div>
          </form> : <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0"><p className="font-semibold">{category.name} {!category.active && <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">Archived</span>}</p>{category.description && <p className="mt-1 text-sm text-[var(--muted)]">{category.description}</p>}{category.keywords.length > 0 && <p className="mt-1 text-xs text-[var(--muted)]">Keywords: {category.keywords.join(", ")}</p>}</div>
            <div className="flex shrink-0 gap-2"><button type="button" onClick={() => setEditingCategory(category.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold"><Pencil size={13} /> Edit</button><button type="button" disabled={busy === `category-${category.id}`} onClick={() => toggleCategory(category)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-60">{category.active ? "Archive" : "Reactivate"}</button></div>
          </div>}
        </li>)}
        {!categories.length && <li className="py-8 text-center text-sm text-[var(--muted)]">No custom categories yet.</li>}
      </ul>
    </section>

    <section className="rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-7">
      <div className="mb-5"><h2 className="text-lg font-semibold">Workspace members</h2><p className="mt-1 text-sm text-[var(--muted)]">Add registered Signal Desk accounts and assign the least-privileged role they need.</p></div>
      <form onSubmit={addMember} className="mb-5 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <label className="text-xs font-semibold">Account email<input type="email" name="email" required maxLength={320} className={fieldClass} placeholder="colleague@example.org" /></label>
        <label className="text-xs font-semibold">Role<select name="role" defaultValue="viewer" className={fieldClass}><option value="viewer">Viewer</option><option value="analyst">Analyst</option><option value="admin">Admin</option></select></label>
        <button className={buttonClass} disabled={busy === "member"}><Plus size={16} /> Add member</button>
        <label className="flex items-start gap-2 text-xs leading-5 text-slate-600 sm:col-span-3">
          <input type="checkbox" name="all_workspaces" className="mt-0.5 rounded border-slate-300 text-[#087f78] focus:ring-[#087f78]" />
          <span><strong>Grant access to all workspaces</strong><br />Available only when you are an administrator in every active workspace.</span>
        </label>
      </form>
      <ul className="divide-y divide-slate-100">
        {members.map((member) => <li key={member.user_id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{member.email ?? member.user_id}</p><p className="mt-1 text-xs text-[var(--muted)]">Joined {new Date(member.joined_at).toLocaleDateString()}</p></div>
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor={`role-${member.user_id}`}>Role for {member.email ?? member.user_id}</label>
            <select id={`role-${member.user_id}`} value={member.role} disabled={busy === `member-${member.user_id}`} onChange={(event) => changeRole(member, event.target.value)} className="rounded-lg border-slate-200 py-2 text-xs font-semibold focus:border-[#087f78] focus:ring-[#087f78]">
              <option value="admin">Admin</option><option value="analyst">Analyst</option><option value="viewer">Viewer</option>
            </select>
            <button type="button" disabled={busy === `member-${member.user_id}`} onClick={() => removeMember(member)} aria-label={`Remove ${member.email ?? member.user_id}`} className="rounded-lg border border-slate-200 p-2 text-red-700 hover:bg-red-50 disabled:opacity-50"><UserMinus size={16} /></button>
          </div>
        </li>)}
      </ul>
    </section>

    <section className="rounded-2xl border border-red-200 bg-white p-5 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="font-semibold text-red-800">Archive workspace</h2><p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">Archiving removes it from workspace selection and blocks member access. Research sources and records remain stored and can only be accessed by trusted service-role operations.</p></div>
        <button type="button" disabled={busy === "archive"} onClick={archiveWorkspace} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"><Archive size={16} /> {busy === "archive" ? "Archiving…" : "Archive workspace"}</button>
      </div>
    </section>
  </div>;
}
