import Link from "next/link";
import { Activity, Building2, CircleHelp, LayoutDashboard, Radio, Settings2, Sparkles } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { WorkspacePicker } from "@/components/workspace-picker";

type Workspace = { id: string; slug: string; name: string };

export function AppShell({
  children,
  userEmail,
  workspaces,
  activeWorkspace,
  activePath = "/",
}: {
  children: React.ReactNode;
  userEmail: string;
  workspaces: Workspace[];
  activeWorkspace?: Workspace;
  activePath?: string;
}) {
  const nav = [
    { href: "/", label: "Lead pipeline", icon: LayoutDashboard },
    { href: "/sources", label: "Sources & schedules", icon: Radio },
    { href: "/activity", label: "Activity log", icon: Activity },
  ];
  return (
    <div className="min-h-screen md:flex">
      <aside className="flex w-full shrink-0 flex-col border-b border-[var(--line)] bg-white md:sticky md:top-0 md:h-screen md:w-[250px] md:border-b-0 md:border-r">
        <Link href="/" className="flex items-center gap-3 px-6 py-6">
          <span className="grid size-10 place-items-center rounded-xl bg-[#dff4ef] text-lg font-bold text-[#087f78]">S</span>
          <span><span className="block text-sm font-bold tracking-[.14em]">SIGNAL DESK</span><span className="mt-1 block text-[10px] tracking-wide text-[var(--muted)]">LEAD RESEARCH WORKSPACE</span></span>
        </Link>
        <div className="px-4 pb-5">
          <label htmlFor="workspace-picker" className="mb-2 flex items-center gap-2 px-2 text-[10px] font-bold uppercase tracking-[.15em] text-[var(--muted)]"><Building2 size={13} /> Workspace</label>
          <WorkspacePicker workspaces={workspaces} activeId={activeWorkspace?.id} />
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:block md:space-y-1">
          {nav.map(({ href, label, icon: Icon }) => {
            const active = activePath === href;
            const query = activeWorkspace ? `?workspace=${activeWorkspace.id}` : "";
            return <Link key={href} href={`${href}${query}`} className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium ${active ? "bg-[#e7f5f1] text-[#087f78]" : "text-slate-600 hover:bg-slate-50"}`}><Icon size={17} />{label}</Link>;
          })}
        </nav>
        <div className="mt-auto hidden px-5 pb-5 md:block">
          <div className="rounded-2xl bg-[#f2f8f6] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold"><Sparkles size={14} className="text-[#087f78]" /> Human-reviewed AI</div>
            <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Research and outreach suggestions stay under your control.</p>
          </div>
          <div className="mt-5 flex items-center gap-3 border-t border-[var(--line)] pt-4">
            <span className="grid size-9 place-items-center rounded-full bg-[#dce9ec] text-xs font-bold">{userEmail.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-slate-600">{userEmail}</span>
            <form action={signOut}><button aria-label="Sign out" title="Sign out" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><Settings2 size={16} /></button></form>
          </div>
        </div>
        <div className="flex items-center justify-between border-t border-[var(--line)] px-5 py-3 text-xs text-[var(--muted)] md:hidden">
          <span className="truncate">{userEmail}</span><form action={signOut}><button className="font-semibold text-[#087f78]">Sign out</button></form>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="flex min-h-[72px] items-center justify-between border-b border-[var(--line)] bg-white/80 px-5 sm:px-8">
          <div><p className="text-xs text-[var(--muted)]">Business development / {activeWorkspace?.name ?? "Workspace"}</p><p className="mt-1 text-sm font-semibold">{activeWorkspace ? "Opportunity intelligence" : "Access required"}</p></div>
          <Link href="/help" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"><CircleHelp size={15} /> Help</Link>
        </header>
        <div className="mx-auto max-w-[1480px] px-5 py-7 sm:px-8 sm:py-9">{children}</div>
      </main>
    </div>
  );
}
