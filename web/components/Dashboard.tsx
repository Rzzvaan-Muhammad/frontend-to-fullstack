'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { LessonMeta } from '../lib/content';
import { exportJson, importJson, summarize, update, useProgress } from '../lib/progress';
import Ring from './Ring';
import { TIER_COLORS } from './LessonList';

export default function Dashboard({ lessons }: { lessons: LessonMeta[] }) {
  const p = useProgress();
  const [msg, setMsg] = useState('');
  const sums = lessons.map((l) => ({ l, s: summarize(p, l) }));
  const done = sums.filter((x) => x.s.done).length;
  const next = sums.find((x) => x.s.status === 'progress') ?? sums.find((x) => !x.s.done);
  const minutesLeft = sums.filter((x) => !x.s.done).reduce((m, x) => m + x.l.minutes * (1 - x.s.pct), 0);
  const perDay = (p.plan.hoursPerDay * 60 * p.plan.daysPerWeek) / 7;
  const finish = new Date(Date.now() + (minutesLeft / Math.max(1, perDay)) * 86400000);
  const revisit = sums.filter(({ l }) => Object.values(p.lessons[l.id]?.answers ?? {}).some((a) => typeof a.score === 'number' && a.score / (a.max || 5) < 0.6));
  const fresh = Object.keys(p.lessons).length === 0;
  const tiers = [1, 2, 3, 4, 5];

  const onImport = async (f?: File) => {
    if (!f) return;
    try { setMsg(importJson(await f.text())); } catch (e: any) { setMsg(e.message ?? 'Could not read that file.'); }
  };

  return (
    <div>
      <section className="border-b-2 border-ink bg-[radial-gradient(circle_at_85%_20%,#d8ff3e_0,#d8ff3e_18%,transparent_18.2%)]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-20 grid lg:grid-cols-[1fr_auto] gap-10 items-center">
          <div>
            <p className="chip bg-ink text-lime">Free · self-paced · real Postgres</p>
            <h1 className="mt-5 text-5xl sm:text-7xl lg:text-8xl font-black tracking-tight leading-[0.92]">Beyond the<br />Frontend.</h1>
            <p className="mt-5 text-lg sm:text-xl max-w-xl text-muted">25 hands-on lessons for frontend developers becoming backend engineers. You break real code, fix it, prove it with a checker, and learn to explain the <strong className="text-ink">mechanism</strong>, the way interviews grade it.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              {next && <Link href={`/lessons/${next.l.slug}/`} className="btn btn-dark text-lg px-6">{fresh ? 'Start' : 'Continue'} with {next.l.id} · {next.l.title} →</Link>}
              {fresh && <Link href="/guides/getting-started/" className="btn btn-light text-lg px-6">Set up first</Link>}
            </div>
          </div>
          <div className="card shadow-hard p-6 flex items-center gap-6 bg-white">
            <Ring pct={done / lessons.length} size={150} stroke={16}>
              <div><p className="text-4xl font-black tabular-nums">{done}</p><p className="text-xs font-bold text-muted">of {lessons.length} done</p></div>
            </Ring>
            <div className="space-y-2 text-sm">
              <p><span className="block text-xs font-extrabold uppercase tracking-wider text-muted">Time left</span><strong className="text-2xl font-black tabular-nums">{Math.ceil(minutesLeft / 60)} h</strong></p>
              <p><span className="block text-xs font-extrabold uppercase tracking-wider text-muted">At your pace</span><strong className="text-lg font-black">{done === lessons.length ? 'Finished!' : finish.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</strong></p>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-12">
        <section>
          <h2 className="text-3xl font-black tracking-tight">Your tiers</h2>
          <div className="mt-5 grid grid-cols-2 md:grid-cols-5 gap-4">
            {tiers.map((t) => {
              const ls = sums.filter((x) => x.l.tier === t);
              const pct = ls.reduce((s, x) => s + x.s.pct, 0) / ls.length;
              return (
                <Link key={t} href="/lessons/" className="card p-4 flex flex-col items-center text-center hover:bg-wash">
                  <Ring pct={pct} size={96} stroke={11} color={TIER_COLORS[t]}><span className="text-xl font-black tabular-nums">{Math.round(pct * 100)}%</span></Ring>
                  <p className="mt-3 text-xs font-extrabold uppercase tracking-wider" style={{ color: TIER_COLORS[t] }}>Tier {t}</p>
                  <p className="text-sm font-bold leading-tight">{ls[0]?.l.tierName}</p>
                  <p className="text-xs text-muted mt-1">{ls.filter((x) => x.s.done).length}/{ls.length} lessons</p>
                </Link>
              );
            })}
          </div>
        </section>

        <div className="grid lg:grid-cols-2 gap-6 items-start">
          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl font-black">Planner</h2>
            <p className="text-sm text-muted mt-1">How much time can you give? The finish date updates as you go.</p>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <label className="text-sm font-bold">Hours a day
                <input type="number" min={0.5} max={12} step={0.5} value={p.plan.hoursPerDay} onChange={(e) => update((q) => { q.plan.hoursPerDay = Math.max(0.5, Number(e.target.value) || 1); })} className="mt-1 w-full rounded-xl border-2 border-line px-3 py-2 text-lg font-black focus:border-ink outline-none" />
              </label>
              <label className="text-sm font-bold">Days a week
                <input type="number" min={1} max={7} value={p.plan.daysPerWeek} onChange={(e) => update((q) => { q.plan.daysPerWeek = Math.min(7, Math.max(1, Number(e.target.value) || 5)); })} className="mt-1 w-full rounded-xl border-2 border-line px-3 py-2 text-lg font-black focus:border-ink outline-none" />
              </label>
            </div>
            <p className="mt-4 text-lg">≈ <strong className="font-black">{Math.ceil(minutesLeft / 60)} hours</strong> left → done around <strong className="font-black">{finish.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</strong>.</p>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl font-black">Revisit</h2>
            <p className="text-sm text-muted mt-1">Lessons where a check question scored under 60%. Re-read the one-liner, then answer again.</p>
            {revisit.length === 0 ? <p className="mt-4 font-bold">Nothing to revisit yet.</p> : (
              <ul className="mt-4 space-y-3">
                {revisit.slice(0, 6).map(({ l }) => (
                  <li key={l.id}><Link href={`/lessons/${l.slug}/#check`} className="block rounded-xl bg-wash p-3 hover:bg-line"><strong>{l.id} · {l.title}</strong><span className="block text-sm text-muted line-clamp-2">{l.remember}</span></Link></li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-black">Lesson log</h2>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-light text-sm" onClick={() => exportJson(p)}>Export progress</button>
              <label className="btn btn-light text-sm cursor-pointer">Import progress<input type="file" accept="application/json,.json" className="hidden" onChange={(e) => onImport(e.target.files?.[0])} /></label>
            </div>
          </div>
          {msg && <p className="mt-3 font-bold">{msg}</p>}
          {p.log.length === 0 ? <p className="mt-4 text-muted">Your log fills itself as you save checker results and scores.</p> : (
            <ul className="mt-4 divide-y divide-line">
              {p.log.slice(0, 8).map((e, i) => (
                <li key={i} className="py-2 flex gap-3 text-sm"><span className="text-muted tabular-nums w-24 shrink-0">{new Date(e.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span><span><strong>{e.lesson}</strong> {e.text}</span></li>
              ))}
            </ul>
          )}
          <Link href="/progress/" className="inline-block mt-4 font-bold underline underline-offset-4">Full progress →</Link>
        </section>
      </div>
    </div>
  );
}
