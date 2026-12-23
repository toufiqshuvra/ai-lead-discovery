"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, ChevronDown, Clipboard, MessageSquareText, Pencil, Sparkles, Trash2 } from "lucide-react";
import { LEAD_STATUSES, type LeadRecord, type LeadStatus } from "@/lib/lead-domain";
import { authenticatedFetch } from "@/lib/supabase/browser";

type Note = { id: string; opportunity_id: string; body: string; author_id: string; created_at: string; updated_at: string | null };

const label = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const dateLabel = (value: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
const dateTimeLabel = (value: string) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));

export function LeadList({
  leads,
  notes,
  canEdit,
  userId,
  canManageAllNotes,
}: {
  leads: LeadRecord[];
  notes: Note[];
  canEdit: boolean;
  userId: string;
  canManageAllNotes: boolean;
}) {
  const router = useRouter();
  const [records, setRecords] = useState(leads);
  const [noteRecords, setNoteRecords] = useState(notes);
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});
  const [editingNote, setEditingNote] = useState<string | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [outreach, setOutreach] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => setRecords(leads), [leads]);
  useEffect(() => setNoteRecords(notes), [notes]);

  async function send(path: string, method: "PATCH" | "POST" | "DELETE", payload: unknown) {
    const response = await authenticatedFetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Could not save your change.");
    return data;
  }

  async function changeStatus(id: string, status: LeadStatus) {
    setSaving(id); setFeedback((previous) => ({ ...previous, [id]: "" }));
    try {
      await send(`/api/leads/${id}/status`, "PATCH", { status });
      setRecords((previous) => previous.map((lead) => lead.id === id ? { ...lead, status } : lead));
      setFeedback((previous) => ({ ...previous, [id]: "Status saved" }));
      router.refresh();
    } catch (error) {
      setFeedback((previous) => ({ ...previous, [id]: error instanceof Error ? error.message : "Unable to update." }));
    } finally { setSaving(null); }
  }

  async function addNote(id: string) {
    const body = noteDraft[id]?.trim();
    if (!body) return;
    setSaving(id); setFeedback((previous) => ({ ...previous, [id]: "" }));
    try {
      const saved = await send(`/api/leads/${id}/notes`, "POST", { body });
      setNoteRecords((previous) => [{ ...saved, opportunity_id: id, author_id: userId, updated_at: null }, ...previous]);
      setNoteDraft((previous) => ({ ...previous, [id]: "" }));
      setFeedback((previous) => ({ ...previous, [id]: "Note saved." }));
    } catch (error) {
      setFeedback((previous) => ({ ...previous, [id]: error instanceof Error ? error.message : "Unable to save note." }));
    } finally { setSaving(null); }
  }

  async function saveNote(leadId: string, note: Note) {
    const body = noteEdits[note.id]?.trim();
    if (!body) return;
    setSaving(note.id);
    setFeedback((previous) => ({ ...previous, [leadId]: "" }));
    try {
      const updated = await send(`/api/leads/${leadId}/notes`, "PATCH", { note_id: note.id, body });
      setNoteRecords((previous) => previous.map((item) => item.id === note.id ? { ...item, body: updated.body, updated_at: updated.updated_at } : item));
      setEditingNote(null);
      setFeedback((previous) => ({ ...previous, [leadId]: "Note updated." }));
    } catch (error) {
      setFeedback((previous) => ({ ...previous, [leadId]: error instanceof Error ? error.message : "Unable to update note." }));
    } finally {
      setSaving(null);
    }
  }

  async function deleteNote(leadId: string, note: Note) {
    if (!window.confirm("Delete this note? This action cannot be undone.")) return;
    setSaving(note.id);
    setFeedback((previous) => ({ ...previous, [leadId]: "" }));
    try {
      await send(`/api/leads/${leadId}/notes`, "DELETE", { note_id: note.id });
      setNoteRecords((previous) => previous.filter((item) => item.id !== note.id));
      setFeedback((previous) => ({ ...previous, [leadId]: "Note deleted." }));
    } catch (error) {
      setFeedback((previous) => ({ ...previous, [leadId]: error instanceof Error ? error.message : "Unable to delete note." }));
    } finally {
      setSaving(null);
    }
  }

  async function saveOutreach(id: string, original: string | null) {
    const draft = outreach[id] ?? original ?? "";
    setSaving(id); setFeedback((previous) => ({ ...previous, [id]: "" }));
    try {
      await send(`/api/leads/${id}/outreach`, "PATCH", { draft });
      setRecords((previous) => previous.map((lead) => lead.id === id ? { ...lead, outreach_draft: draft } : lead));
      setFeedback((previous) => ({ ...previous, [id]: "Draft saved — review before sending." }));
      router.refresh();
    } catch (error) {
      setFeedback((previous) => ({ ...previous, [id]: error instanceof Error ? error.message : "Unable to save draft." }));
    } finally { setSaving(null); }
  }

  if (!records.length) return <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
    <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-[#e7f5f1] text-[#087f78]"><Sparkles size={21} /></div>
    <h3 className="mt-4 text-base font-semibold">No leads match this view</h3>
    <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--muted)]">Try another search or status filter, or configure a source and request your first research run.</p>
  </div>;

  return <div className="space-y-4">
    {records.map((lead) => {
      const leadNotes = noteRecords.filter((note) => note.opportunity_id === lead.id);
      const shownNotes = expandedNotes[lead.id] ? leadNotes : leadNotes.slice(0, 2);
      return <article key={lead.id} className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-[0_1px_2px_rgba(15,35,45,.03)]">
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${lead.record_type === "article" ? "bg-indigo-50 text-indigo-700" : "bg-emerald-50 text-emerald-700"}`}>{lead.record_type === "article" ? "Research article" : "Lead"}</span>
                {lead.ai_classification && <span className="rounded-full bg-[#e7f5f1] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#087f78]">{lead.ai_classification}</span>}
                <span className="text-xs text-[var(--muted)]">Added {dateLabel(lead.discovered_at)}</span>
                {lead.ai_relevance_score !== null && <span className="lead-match-score ml-auto rounded-full bg-[#f2f6f7] px-2.5 py-1 text-xs font-semibold text-slate-700">{lead.ai_relevance_score}/100 match</span>}
              </div>
              <h3 className="text-lg font-semibold leading-snug">{lead.url ? <a href={lead.url} target="_blank" rel="noreferrer" className="hover:text-[#087f78]">{lead.title} <ArrowUpRight className="inline" size={15} /></a> : lead.title}</h3>
              <p className="mt-1 text-sm font-medium text-slate-600">{lead.company ?? "Organization not identified"}</p>
              {(lead.research_metadata?.researchers?.length || lead.research_metadata?.funding?.length) ? <div className="mt-2 space-y-1 text-xs text-[var(--muted)]">
                {lead.research_metadata.institution && <p><strong className="text-slate-600">Institution:</strong> {lead.research_metadata.institution}</p>}
                {lead.research_metadata.researchers?.length ? <p><strong className="text-slate-600">Researchers:</strong> {lead.research_metadata.researchers.slice(0, 5).join(", ")}</p> : null}
                {lead.research_metadata.funding?.length ? <p><strong className="text-slate-600">Funding:</strong> {lead.research_metadata.funding.slice(0, 3).join(" · ")}</p> : null}
              </div> : null}
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-[var(--muted)]">{lead.description || "No description provided by the source."}</p>
              {lead.ai_summary && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600"><strong className="text-slate-800">AI summary: </strong>{lead.ai_summary}</p>}
              {lead.ai_explanation && <div className="mt-4 flex gap-2 rounded-xl bg-[#f6faf9] p-3 text-xs leading-5 text-slate-600"><Sparkles size={15} className="mt-0.5 shrink-0 text-[#087f78]" /><p><strong className="text-slate-800">Why it may fit: </strong>{lead.ai_explanation}</p></div>}
            </div>
            <div className="flex shrink-0 flex-row items-center gap-2 lg:w-44 lg:flex-col lg:items-stretch">
              <label className="sr-only" htmlFor={`status-${lead.id}`}>Update status for {lead.title}</label>
              <div className="relative flex-1">
                <select id={`status-${lead.id}`} disabled={!canEdit || saving === lead.id} value={lead.status} onChange={(event) => changeStatus(lead.id, event.target.value as LeadStatus)} className="w-full appearance-none rounded-xl border-slate-200 bg-white py-2.5 pl-3 pr-9 text-xs font-semibold focus:border-[#087f78] focus:ring-[#087f78] disabled:opacity-60">
                  {LEAD_STATUSES.map((status) => <option key={status} value={status}>{label(status)}</option>)}
                </select>
                <ChevronDown size={14} className="pointer-events-none absolute right-3 top-3 text-slate-400" />
              </div>
              {lead.url && <a href={lead.url} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-xl border border-slate-200 text-slate-500 hover:border-[#087f78] hover:text-[#087f78] lg:w-full lg:flex lg:justify-center lg:gap-2"><ArrowUpRight size={16} /><span className="hidden text-xs font-semibold lg:inline">View source</span></a>}
            </div>
          </div>
        </div>
        <div className="grid border-t border-[var(--line)] bg-[#fcfdfd] lg:grid-cols-2">
          <div className="border-b border-[var(--line)] p-5 lg:border-b-0 lg:border-r sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold"><MessageSquareText size={15} className="text-[#087f78]" /> Notes <span className="font-normal text-[var(--muted)]">{leadNotes.length}</span></div>
              {leadNotes.length > 2 && <button aria-expanded={Boolean(expandedNotes[lead.id])} onClick={() => setExpandedNotes((previous) => ({ ...previous, [lead.id]: !previous[lead.id] }))} className="text-[10px] font-semibold text-[#087f78]">{expandedNotes[lead.id] ? "Show recent" : "View history"}</button>}
            </div>
            {shownNotes.map((note) => {
              const canManageNote = canEdit && (canManageAllNotes || note.author_id === userId);
              return <div key={note.id} className="mb-2 rounded-lg bg-white p-2.5 text-xs leading-5 text-slate-600">
                {editingNote === note.id ? <textarea aria-label="Edit note" autoFocus value={noteEdits[note.id] ?? note.body} onChange={(event) => setNoteEdits((previous) => ({ ...previous, [note.id]: event.target.value }))} rows={3} className="w-full rounded-md border-slate-200 text-xs" /> : <p className="whitespace-pre-wrap">{note.body}</p>}
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                  <span>{dateTimeLabel(note.created_at)}{note.updated_at && new Date(note.updated_at) > new Date(note.created_at) ? ` · Edited ${dateTimeLabel(note.updated_at)}` : ""}</span>
                  {canManageNote && <span className="flex gap-2">
                    {editingNote === note.id ? <>
                      <button disabled={saving === note.id} onClick={() => saveNote(lead.id, note)} className="font-semibold text-[#087f78] disabled:opacity-40">Save</button>
                      <button onClick={() => { setEditingNote(null); setNoteEdits((previous) => { const next = { ...previous }; delete next[note.id]; return next; }); }} className="font-semibold">Cancel</button>
                    </> : <>
                      <button aria-label="Edit note" onClick={() => { setEditingNote(note.id); setNoteEdits((previous) => ({ ...previous, [note.id]: note.body })); }} className="inline-flex items-center gap-1 font-semibold text-[#087f78]"><Pencil size={10} /> Edit</button>
                      <button aria-label="Delete note" disabled={saving === note.id} onClick={() => deleteNote(lead.id, note)} className="inline-flex items-center gap-1 font-semibold text-red-700 disabled:opacity-40"><Trash2 size={10} /> Delete</button>
                    </>}
                  </span>}
                </div>
              </div>;
            })}
            <div className="flex gap-2">
              <input aria-label="Add a note" disabled={!canEdit} value={noteDraft[lead.id] ?? ""} onChange={(event) => setNoteDraft((previous) => ({ ...previous, [lead.id]: event.target.value }))} placeholder="Add a private note…" className="min-w-0 flex-1 rounded-lg border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#087f78] focus:ring-[#087f78]" />
              <button disabled={!canEdit || saving === lead.id || !noteDraft[lead.id]?.trim()} onClick={() => addNote(lead.id)} className="rounded-lg bg-[#123e43] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Add</button>
            </div>
          </div>
          <div className="p-5 sm:p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold"><Clipboard size={15} className="text-[#087f78]" /> Outreach draft <span className="font-normal text-[var(--muted)]">human review required</span></div>
              {lead.outreach_draft && <button onClick={() => navigator.clipboard.writeText(outreach[lead.id] ?? lead.outreach_draft ?? "")} title="Copy draft" className="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-[#087f78]"><Clipboard size={14} /></button>}
            </div>
            {lead.outreach_draft ? <>
              <textarea disabled={!canEdit} aria-label={`Outreach draft for ${lead.title}`} value={outreach[lead.id] ?? lead.outreach_draft} onChange={(event) => setOutreach((previous) => ({ ...previous, [lead.id]: event.target.value }))} rows={4} className="w-full resize-y rounded-xl border-slate-200 bg-white px-3 py-2.5 text-xs leading-5 focus:border-[#087f78] focus:ring-[#087f78] disabled:opacity-70" />
              <button disabled={!canEdit || saving === lead.id || (outreach[lead.id] ?? lead.outreach_draft) === lead.outreach_draft} onClick={() => saveOutreach(lead.id, lead.outreach_draft)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"><Check size={13} /> Save edits</button>
            </> : <p className="rounded-xl border border-dashed border-slate-200 bg-white p-3 text-xs leading-5 text-[var(--muted)]">An outreach suggestion will appear here after the worker classifies this lead.</p>}
            {feedback[lead.id] && <p role="status" className="mt-2 text-[11px] text-slate-500">{feedback[lead.id]}</p>}
          </div>
        </div>
      </article>;
    })}
  </div>;
}
