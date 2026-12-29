'use client';
import Link from 'next/link';
import type { LessonMeta } from '../lib/content';
import { summarize, useProgress } from '../lib/progress';

export const TIER_COLORS: Record<number, string> = { 1: '#2F5BFF', 2: '#E8590C', 3: '#0E9F6E', 4: '#7C3AED', 5: '#64748B' };
export const TIER_SHORT: Record<number, string> = { 1: 'Database fundamentals', 2: 'Transactions & concurrency', 3: 'The ORM underneath', 4: 'Runtime & API design', 5: 'Production concerns' };
const STATUS = { done: { label: 'Done', cls: 'bg-goodsoft text-good' }, progress: { label: 'In progress', cls: 'bg-soft text-accent' }, todo: { label: 'Not started', cls: 'bg-surface text-muted' } };

export default function LessonList({ lessons }: { lessons: LessonMeta[] }) {
  const p = useProgress();
  return (
    <div className="mt-8 space-y-10">
      {[1, 2, 3, 4, 5].map((t) => {
        const ls = lessons.filter((l) => l.tier === t);
        const done = ls.filter((l) => summarize(p, l).done).length;
        return (
          <section key={t}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="w-3 h-3 rounded-[4px]" style={{ background: TIER_COLORS[t] }} />
              <h2 className="font-display font-semibold text-xl sm:text-2xl">Tier {t} · {ls[0].tierName}</h2>
              <span className="ml-auto text-sm text-muted tabular-nums">{done}/{ls.length} done</span>
            </div>
            <div className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {ls.map((l, i) => {
                const s = summarize(p, l);
                return (
                  <Link key={l.id} href={`/lessons/${l.slug}/`} style={{ animationDelay: `${i * 0.05}s` }} className="a-rise lift card p-5 flex flex-col">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[13px] font-semibold" style={{ color: TIER_COLORS[t] }}>{l.id}</span>
                      <span className={`chip ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                    </div>
                    <h3 className="mt-2 font-display font-semibold text-lg leading-snug">{l.title}</h3>
                    <p className="mt-1.5 text-sm text-muted line-clamp-2 flex-1">{l.remember}</p>
                    <div className="mt-4 h-1.5 rounded-full bg-line overflow-hidden"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.round(s.pct * 100)}%`, background: TIER_COLORS[t] }} /></div>
                    <p className="mt-2 text-[12px] text-muted">~{Math.round(l.minutes / 6) / 10} h{s.graded ? ` · questions ${s.score}/${l.maxPoints}` : ''}</p>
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
