'use client';
import Link from 'next/link';
import type { LessonMeta } from '../lib/content';
import { summarize, useProgress } from '../lib/progress';

export const TIER_COLORS: Record<number, string> = { 1: '#2F5BFF', 2: '#FF4D2E', 3: '#0E9F6E', 4: '#7C3AED', 5: '#111111' };
const STATUS = { done: { label: 'Done', cls: 'bg-ink text-lime' }, progress: { label: 'In progress', cls: 'bg-lime text-ink border-2 border-ink' }, todo: { label: 'Not started', cls: 'bg-wash text-muted' } };

export default function LessonList({ lessons }: { lessons: LessonMeta[] }) {
  const p = useProgress();
  const tiers = [...new Set(lessons.map((l) => l.tier))].sort();
  return (
    <div className="mt-10 space-y-12">
      {tiers.map((t) => {
        const ls = lessons.filter((l) => l.tier === t);
        const done = ls.filter((l) => summarize(p, l).done).length;
        return (
          <section key={t}>
            <div className="flex flex-wrap items-end justify-between gap-2 border-b-4 pb-3" style={{ borderColor: TIER_COLORS[t] }}>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight"><span style={{ color: TIER_COLORS[t] }}>Tier {t}</span> · {ls[0].tierName}</h2>
              <p className="font-bold text-muted tabular-nums">{done}/{ls.length} done</p>
            </div>
            <div className="mt-5 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {ls.map((l) => {
                const s = summarize(p, l);
                return (
                  <Link key={l.id} href={`/lessons/${l.slug}/`} className="card p-5 hover:-translate-y-0.5 hover:shadow-hard transition flex flex-col">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-black" style={{ color: TIER_COLORS[t] }}>{l.id}</span>
                      <span className={`chip ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                    </div>
                    <h3 className="mt-2 text-xl font-black leading-tight">{l.title}</h3>
                    <p className="mt-2 text-sm text-muted line-clamp-3 flex-1">{l.remember}</p>
                    <div className="mt-4 h-2 rounded-full bg-wash overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.round(s.pct * 100)}%`, background: TIER_COLORS[t] }} /></div>
                    <p className="mt-2 text-xs font-bold text-muted">~{Math.round(l.minutes / 6) / 10} h{s.graded ? ` · questions ${s.score}/${l.maxPoints}` : ''}</p>
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
