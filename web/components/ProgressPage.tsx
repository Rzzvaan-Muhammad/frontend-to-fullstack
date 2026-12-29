'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { LessonMeta } from '../lib/content';
import { exportJson, importJson, resetAll, summarize, update, useProgress } from '../lib/progress';
import { TIER_COLORS } from './LessonList';

export default function ProgressPage({ lessons }: { lessons: LessonMeta[] }) {
  const p = useProgress();
  const [msg, setMsg] = useState('');
  const [note, setNote] = useState('');
  const onImport = async (f?: File) => {
    if (!f) return;
    try { setMsg(importJson(await f.text())); } catch (e: any) { setMsg(e.message ?? 'Could not read that file.'); }
  };
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-10">
      <div>
        <h1 className="a-rise font-display font-bold text-3xl sm:text-5xl tracking-tight">{p.owner ? `${p.owner}'s progress` : 'Your progress'}</h1>
        <p className="mt-3 text-muted max-w-2xl">Saved in this browser only, never on a server. Export a file to back it up or move to another device, then import it there.</p>
      </div>

      <section className="a-rise card p-5 sm:p-6 flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" onClick={() => exportJson(p)}>Export progress (.json)</button>
        <label className="btn btn-ghost cursor-pointer">Import a progress file<input type="file" accept="application/json,.json" className="hidden" onChange={(e) => onImport(e.target.files?.[0])} /></label>
        <button className="btn btn-ghost" onClick={() => { if (confirm('Delete all progress saved in this browser? Export first if you want a copy.')) { resetAll(); setMsg('Progress cleared.'); } }}>Reset</button>
        {msg && <p className="w-full font-bold">{msg}</p>}
      </section>

      <section>
        <h2 className="font-display font-semibold text-xl">All lessons</h2>
        <div className="mt-4 overflow-x-auto card">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left"><tr><th className="p-3">Lesson</th><th className="p-3">Read</th><th className="p-3">Practice</th><th className="p-3">Questions</th><th className="p-3">Status</th></tr></thead>
            <tbody>
              {lessons.map((l) => {
                const s = summarize(p, l); const pr = p.lessons[l.id]?.practice;
                return (
                  <tr key={l.id} className="border-t border-line">
                    <td className="p-3"><Link href={`/lessons/${l.slug}/`} className="font-bold hover:underline"><span style={{ color: TIER_COLORS[l.tier] }}>{l.id}</span> {l.title}</Link></td>
                    <td className="p-3 tabular-nums">{s.read}/{l.sectionIds.length}</td>
                    <td className="p-3 tabular-nums">{pr ? (pr.manual ? 'done' : `${pr.passed}/${pr.total}`) : '–'}</td>
                    <td className="p-3 tabular-nums">{s.graded ? `${s.score}/${l.maxPoints}` : '–'}</td>
                    <td className="p-3"><span className={`chip ${s.done ? 'bg-goodsoft text-good' : s.started ? 'bg-soft text-accent' : 'bg-surface text-muted'}`}>{s.done ? 'Done' : s.started ? 'In progress' : 'Not started'}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display font-semibold text-xl">Lesson log</h2>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) { update((q) => { q.log.unshift({ at: new Date().toISOString(), text: note.trim() }); }); setNote(''); } }}>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note: what you learned today, what to revisit" className="flex-1 min-w-0 rounded-xl border border-line bg-bg px-3 py-2 focus:border-accent outline-none" />
          <button className="btn btn-primary">Add</button>
        </form>
        <ul className="mt-4 divide-y divide-line">
          {p.log.map((e, i) => (
            <li key={i} className="py-2 flex gap-3 text-sm"><span className="text-muted tabular-nums w-28 shrink-0">{new Date(e.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit' })}</span><span><strong>{e.lesson}</strong> {e.text}</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
