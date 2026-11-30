import Link from "next/link";

export default function HelpPage() {
  return <main className="mx-auto max-w-3xl px-5 py-12">
    <Link href="/" className="text-sm font-semibold text-[#087f78]">← Back to Signal Desk</Link>
    <p className="mt-8 text-xs font-bold uppercase tracking-[.17em] text-[#087f78]">Getting started</p>
    <h1 className="mt-2 text-3xl font-semibold">Workspace guide</h1>
    <div className="mt-8 space-y-6 text-sm leading-7 text-slate-600">
      <section><h2 className="font-semibold text-[var(--ink)]">Research sources</h2><p>On Sources & schedules, enter a site and operation already installed in your API Anything environment. Configure documented source arguments and link to source terms. The worker calls the documented Node interface with <code>maxTier: 1</code>; it does not browse, log in, send writes, or retry a blocked or rate-limited result through another route.</p></section>
      <section><h2 className="font-semibold text-[var(--ink)]">Lead review</h2><p>Scores, classifications, and outreach copy are AI-generated suggestions, not factual verification. Verify each opportunity against its source and edit drafts before use. The application never sends outreach automatically.</p></section>
      <section><h2 className="font-semibold text-[var(--ink)]">Workspace privacy</h2><p>InNeed Cloud and Translara have separate data and membership boundaries. Administrators grant workspace access. A signed-in account without membership cannot view business data. Viewer access is read-only; analysts can configure research and update the pipeline.</p></section>
      <section><h2 className="font-semibold text-[var(--ink)]">CSV</h2><p>Exports follow the current search and status filter. Spreadsheet formula prefixes are neutralized and rows are deduplicated by source identifier.</p></section>
      <section><h2 className="font-semibold text-[var(--ink)]">Operations and deployment</h2><p>See the repository README and <code>docs/DEPLOYMENT.md</code> for Supabase migration, Vercel web deployment, and separate worker hosting instructions.</p></section>
    </div>
  </main>;
}
