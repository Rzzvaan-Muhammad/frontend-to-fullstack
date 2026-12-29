'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { LessonMeta } from '../lib/content';
import { importJson, lessonState, summarize, update, useProgress } from '../lib/progress';
import { TIER_COLORS, TIER_SHORT } from './LessonList';

export default function Dashboard({ lessons }: { lessons: LessonMeta[] }) {
  const p = useProgress();
  const [msg, setMsg] = useState('');
  const sums = lessons.map((l) => ({ l, s: summarize(p, l) }));
  const done = sums.filter((x) => x.s.done).length;
  const next = sums.find((x) => x.s.status === 'progress') ?? sums.find((x) => !x.s.done);
  const minutesLeft = sums.filter((x) => !x.s.done).reduce((m, x) => m + x.l.minutes * (1 - x.s.pct), 0);
  const perDay = (p.plan.hoursPerDay * 60 * p.plan.daysPerWeek) / 7;
  const finish = new Date(Date.now() + (minutesLeft / Math.max(1, perDay)) * 86400000);
  const graded = sums.flatMap(({ l }) => Object.values(p.lessons[l.id]?.answers ?? {}).filter((a) => typeof a.score === 'number'));
  const avg = graded.length ? Math.round((graded.reduce((s, a) => s + (a.score ?? 0), 0) / graded.reduce((s, a) => s + (a.max ?? 5), 0)) * 100) : null;
  const revisit = sums.flatMap(({ l }) => Object.entries(p.lessons[l.id]?.answers ?? {})
    .filter(([, a]) => typeof a.score === 'number' && a.score / (a.max || 5) < 0.6)
    .map(([q, a]) => ({ l, q, a })));
  const fresh = Object.keys(p.lessons).length === 0;

  // what step is next inside the next lesson
  const ns = next ? lessonState(p, next.l.id) : {};
  const nRead = next ? next.l.sectionIds.filter((s) => ns.read?.[s]).length : 0;
  const nPractice = !!ns.practice && ns.practice.total > 0 && ns.practice.passed >= ns.practice.total;
  const nextStep = !next ? null : nRead < next.l.sectionIds.length ? { key: 'learn', label: 'Learn', hash: `#learn-${Math.min(nRead + 1, next.l.sectionIds.length)}` } : !nPractice ? { key: 'practice', label: 'Practice', hash: '#practice' } : { key: 'check', label: 'Check', hash: '#check-1' };

  const onImport = async (f?: File) => {
    if (!f) return;
    try { setMsg(importJson(await f.text())); } catch (e: any) { setMsg(e.message ?? 'Could not read that file.'); }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-10 flex flex-col gap-5 sm:gap-6">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 sm:gap-6">
        <section className="a-rise lift card p-5 sm:p-7 flex flex-col gap-3">
          <p className="text-sm text-muted">{fresh ? 'Backend for frontend developers · free · self-paced' : `Welcome back${p.owner ? `, ${p.owner}` : ''}`}</p>
          {next ? (
            <>
              <h1 className="font-display font-bold text-[28px] sm:text-[34px] leading-tight tracking-tight">{fresh ? 'Start with' : 'Next up:'} {next.l.id} · {next.l.title}</h1>
              <p className="text-muted text-[16px] leading-relaxed max-w-2xl">{next.l.remember}</p>
              {!fresh && nextStep && (
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  {(['learn', 'practice', 'check'] as const).map((k, i) => {
                    const order = ['learn', 'practice', 'check'].indexOf(nextStep.key);
                    const state = i < order ? 'text-good' : i === order ? 'text-accent' : 'text-muted';
                    return <span key={k} className={`flex items-center gap-2 ${state}`}>{i > 0 && <span className="text-line">—</span>}{i < order ? '✓' : i === order ? '●' : '○'} {k[0].toUpperCase() + k.slice(1)}</span>;
                  })}
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-3">
                <Link href={`/lessons/${next.l.slug}/${nextStep?.hash ?? ''}`} className="btn btn-primary !min-h-12 px-6 text-[16px]">{fresh ? 'Start lesson' : ({ learn: 'Continue learning', practice: 'Continue practice', check: 'Go to the check' } as Record<string, string>)[nextStep?.key ?? 'learn']} →</Link>
                {fresh ? <Link href="/guides/getting-started/" className="btn btn-ghost !min-h-12">Set up first</Link> : <Link href="/lessons/" className="btn btn-ghost !min-h-12">All lessons</Link>}
              </div>
            </>
          ) : <h1 className="font-display font-bold text-3xl">All 25 lessons done. 🎉</h1>}
        </section>

        <section className="a-rise d1 lift card p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-baseline gap-2"><span className="font-display font-bold text-5xl tabular-nums">{done}</span><span className="text-muted">of {lessons.length} lessons</span></div>
          <div className="h-2 rounded-full bg-line overflow-hidden"><div className="a-grow h-2 rounded-full bg-accent" style={{ width: `${(done / lessons.length) * 100}%` }} /></div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <Stat label="Time left" value={`${Math.ceil(minutesLeft / 60)} h`} />
            <Stat label="Finish around" value={done === lessons.length ? 'Done' : finish.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} />
            <Stat label="Avg. score" value={avg === null ? '–' : `${avg}%`} />
            <div className="col-span-2">
              <p className="text-[12px] text-muted">Your pace</p>
              <div className="mt-1 flex items-center gap-1.5 text-sm whitespace-nowrap">
                <input aria-label="Hours a day" type="number" min={0.5} max={12} step={0.5} value={p.plan.hoursPerDay} onChange={(e) => update((q) => { q.plan.hoursPerDay = Math.max(0.5, Number(e.target.value) || 1); })} className="w-14 rounded-lg border border-line bg-bg px-2 py-1 font-semibold tabular-nums focus:border-accent outline-none" />
                <span className="text-muted">hours a day,</span>
                <input aria-label="Days a week" type="number" min={1} max={7} value={p.plan.daysPerWeek} onChange={(e) => update((q) => { q.plan.daysPerWeek = Math.min(7, Math.max(1, Number(e.target.value) || 5)); })} className="w-12 rounded-lg border border-line bg-bg px-2 py-1 font-semibold tabular-nums focus:border-accent outline-none" />
                <span className="text-muted">days a week</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="a-rise d2 card p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline gap-2"><h2 className="font-display font-semibold text-xl">Your path</h2><span className="sm:ml-auto text-[13px] text-muted">Any order works; this is the suggested one</span></div>
        <div className="mt-4 flex flex-col gap-3.5">
          {[1, 2, 3, 4, 5].map((t) => {
            const ls = sums.filter((x) => x.l.tier === t);
            return (
              <div key={t} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                <div className="sm:w-60 shrink-0 flex items-center gap-2.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: TIER_COLORS[t] }} /><span className="text-sm font-semibold">{TIER_SHORT[t]}</span></div>
                <div className="flex flex-wrap gap-2">
                  {ls.map(({ l, s }) => {
                    const cur = next?.l.id === l.id;
                    return (
                      <Link key={l.id} href={`/lessons/${l.slug}/`} title={`${l.id} · ${l.title}`} style={{ animationDelay: `${0.25 + l.num * 0.03}s` }}
                        className={`a-pop min-w-[52px] h-9 px-2.5 rounded-[9px] grid place-items-center font-mono text-[13px] font-semibold transition-transform hover:-translate-y-0.5 ${s.done ? 'bg-ink text-bg' : cur ? 'bg-soft text-accent ring-2 ring-accent ring-inset' : s.started ? 'bg-soft text-accent' : 'bg-surface text-muted'}`}>{l.id}</Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-5 sm:gap-6">
        <section className="a-rise d3 lift card p-5 sm:p-6">
          <h2 className="font-display font-semibold text-lg">Revisit</h2>
          {revisit.length === 0 ? <p className="mt-2 text-sm text-muted">Questions you score under 60% show up here.</p> : (
            <ul className="mt-3 flex flex-col gap-2.5">
              {revisit.slice(0, 5).map(({ l, q, a }) => (
                <li key={l.id + q}><Link href={`/lessons/${l.slug}/#check-${Number(q.slice(1)) + (l.hasFill ? 1 : 0)}`} className="block text-sm hover:text-accent"><strong>{l.id} {l.title}</strong> <span className="text-muted">· {q} {a.score}/{a.max}</span></Link></li>
              ))}
            </ul>
          )}
        </section>
        <section className="a-rise d4 lift card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <h2 className="font-display font-semibold text-lg">Recent</h2>
            <label className="ml-auto text-[13px] font-semibold text-accent cursor-pointer hover:underline">Import progress<input type="file" accept="application/json,.json" className="hidden" onChange={(e) => onImport(e.target.files?.[0])} /></label>
          </div>
          {msg && <p className="mt-2 text-sm font-semibold">{msg}</p>}
          {p.log.length === 0 ? <p className="mt-2 text-sm text-muted">Your log fills itself as you save check results and scores.</p> : (
            <ul className="mt-3 flex flex-col gap-2">
              {p.log.slice(0, 5).map((e, i) => <li key={i} className="text-sm"><span className="text-muted tabular-nums">{new Date(e.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span> · <strong>{e.lesson}</strong> {e.text}</li>)}
            </ul>
          )}
        </section>
      </div>
      <p className="text-[13px] text-muted text-center pt-2">By Muhammad Rizwan · lessons CC BY-NC 4.0, code MIT · progress stays in this browser (<Link href="/progress/" className="underline underline-offset-2">export it</Link>)</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><p className="text-[12px] text-muted">{label}</p><p className="mt-0.5 font-display font-semibold text-lg tabular-nums">{value}</p></div>;
}
