import Link from "next/link";
import { Activity, Building2, CircleHelp, LayoutDashboard, LogOut, Radio, UserRound, Sparkles } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { WorkspacePicker } from "@/components/workspace-picker";
import { ThemeControl } from "@/components/theme-control";
import { WorkspaceTitle } from "@/components/workspace-title";
import { AuthSession } from "@/components/auth-session";

type Workspace = { id: string; slug: string; name: string };
type WorkspaceRole = "admin" | "analyst" | "viewer";

export function AppShell({
  children,
  userEmail,
  workspaces,
  activeWorkspace,
  activeRole,
  activePath = "/",
}: {
  children: React.ReactNode;
  userEmail: string;
  workspaces: Workspace[];
  activeWorkspace?: Workspace;
  activeRole?: WorkspaceRole;
  activePath?: string;
}) {
  const nav = [
    { href: "/", label: "Lead pipeline", icon: LayoutDashboard },
    { href: "/sources", label: "Sources & schedules", icon: Radio },
    { href: "/activity", label: "Activity log", icon: Activity },
    ...(activeWorkspace && activeRole === "admin"
      ? [{ href: `/workspaces/${activeWorkspace.id}/settings`, label: "Workspace settings", icon: Building2 }]
      : []),
  ];
  return (
    <div className="min-h-screen md:flex">
      <AuthSession />
      <WorkspaceTitle workspaceName={activeWorkspace?.name} />
      <aside className="flex w-full shrink-0 flex-col border-b border-[var(--line)] bg-white md:sticky md:top-0 md:h-screen md:w-[250px] md:border-b-0 md:border-r">
        <Link href={activeWorkspace ? `/?workspace=${activeWorkspace.id}` : "/"} prefetch={false} aria-label="Signal Desk dashboard" className="flex items-center px-5 py-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/single_desk.svg" alt="Signal Desk" className="signal-desk-logo h-12 w-auto max-w-[198px]" />
        </Link>
        <div className="px-4 pb-5">
          <label htmlFor="workspace-picker" className="mb-2 flex items-center gap-2 px-2 text-[10px] font-bold uppercase tracking-[.15em] text-[var(--muted)]"><Building2 size={13} /> Workspace</label>
          <WorkspacePicker workspaces={workspaces} activeId={activeWorkspace?.id} />
        </div>
        <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:space-y-1">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = activePath === href;
            const query = activeWorkspace ? `?workspace=${activeWorkspace.id}` : "";
            return <Link key={href} prefetch={false} aria-current={active ? "page" : undefined} href={`${href}${query}`} className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${active ? "bg-[#e7f5f1] text-[#087f78]" : "text-slate-600 hover:bg-slate-50"}`}><Icon size={17} />{label}</Link>;
          })}
        </nav>
        <div className="mt-auto hidden px-5 pb-5 md:block">
          <div className="rounded-2xl bg-[#f2f8f6] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold"><Sparkles size={14} className="text-[#087f78]" /> Human-reviewed AI</div>
            <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Research and outreach suggestions stay under your control.</p>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="flex min-h-[72px] items-center justify-between gap-3 border-b border-[var(--line)] bg-white/80 px-4 sm:px-8">
          <div className="min-w-0"><p className="truncate text-[11px] text-[var(--muted)]">Signal Desk / {activeWorkspace?.name ?? "Workspace"}</p><p className="mt-1 truncate text-sm font-semibold">{activeWorkspace ? "Opportunity intelligence" : "Access required"}</p></div>
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <Link href={`/help${activeWorkspace ? `?workspace=${activeWorkspace.id}` : ""}`} className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"><CircleHelp size={15} /><span className="hidden sm:inline">Help</span></Link>
            <details className="group relative">
              <summary aria-label="Open account menu" className="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-2.5 py-2 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                <span className="grid size-7 place-items-center rounded-full bg-[#dff4ef] text-xs font-bold text-[#087f78]">{userEmail.slice(0, 1).toUpperCase()}</span>
                <span className="hidden max-w-36 truncate text-xs font-medium text-slate-700 sm:inline">{userEmail}</span>
                <UserRound size={14} className="text-slate-500" />
              </summary>
              <div className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-[var(--line)] bg-white p-3 shadow-xl">
                <p className="truncate border-b border-[var(--line)] px-2 pb-3 text-xs font-semibold">{userEmail}</p>
                <ThemeControl />
                <form action={signOut} className="mt-3 border-t border-[var(--line)] pt-3">
                  <button className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50"><LogOut size={16} /> Sign out</button>
                </form>
              </div>
            </details>
          </div>
        </header>
        <div className="mx-auto max-w-[1480px] px-5 py-7 sm:px-8 sm:py-9">{children}</div>
      </main>
    </div>
  );
}
