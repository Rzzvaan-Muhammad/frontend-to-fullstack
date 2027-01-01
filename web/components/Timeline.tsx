'use client';
// A click-through timeline: each step shows what every request does and what the database holds.
import { useEffect, useRef, useState } from 'react';
import type { TimelineSpec } from '../lib/visuals';

export default function Timeline({ cols, dbLabel, steps, verdict }: TimelineSpec) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = steps.length - 1;
  const cur = steps[i];

  useEffect(() => {
    if (!playing) return;
    if (i >= last) { setPlaying(false); return; }
    timer.current = setTimeout(() => setI((x) => Math.min(last, x + 1)), 1700);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [playing, i, last]);

  const play = () => {
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setI(last); return; }
    if (i >= last) setI(0);
    setPlaying(true);
  };

  return (
    <div className="w-full flex flex-col gap-4">
      {/* grid: time | one column per request | database */}
      {/* phones: one card per step */}
      <ol className="sm:hidden flex flex-col gap-2">
        {steps.map((s, k) => {
          const shown = k <= i, active = k === i;
          return (
            <li key={k}>
              <button onClick={() => { setPlaying(false); setI(k); }} className={`w-full text-left rounded-xl px-3 py-2.5 transition-all duration-300 ${!shown ? 'opacity-25' : ''} ${active ? (s.bad ? 'bg-badsoft' : 'bg-soft') : 'bg-bg border border-line'}`}>
                <div className="flex items-center justify-between gap-3">
                  <span className={`font-mono text-[12px] font-semibold ${active ? (s.bad ? 'text-bad' : 'text-accent') : 'text-muted'}`}>{s.t}</span>
                  <span className={`font-mono text-[12px] font-semibold ${active && s.bad ? 'text-bad' : 'text-ink'}`}>{dbLabel}: {s.db}</span>
                </div>
                {s.cells.map((c, ci) => c ? <p key={ci} className={`mt-1 text-[13px] leading-snug ${active ? 'font-semibold' : ''}`}><span className="text-muted font-normal">{cols[ci]}: </span>{c}</p> : null)}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="hidden sm:block overflow-x-auto -mx-1 px-1">
        <div className="min-w-[520px] grid gap-x-3" style={{ gridTemplateColumns: `44px repeat(${cols.length}, minmax(0, 1fr)) 120px` }}>
          <span />
          {cols.map((c) => <span key={c} className="text-[12px] font-semibold text-muted pb-2">{c}</span>)}
          <span className="text-[12px] font-semibold text-muted pb-2 text-right">{dbLabel}</span>
          {steps.map((s, k) => {
            const shown = k <= i, active = k === i;
            return (
              <div key={k} className="contents">
                <button onClick={() => { setPlaying(false); setI(k); }} aria-label={`Go to ${s.t}`}
                  className={`self-stretch my-0.5 rounded-l-lg pl-2 text-left font-mono text-[12px] font-semibold transition-colors ${active ? 'text-accent' : shown ? 'text-ink' : 'text-muted/50'}`}>{s.t}</button>
                {cols.map((_, c) => (
                  <div key={c} className={`my-0.5 rounded-lg px-2.5 py-2 text-[13px] leading-snug transition-all duration-300 ${!shown ? 'opacity-20' : ''} ${s.cells[c] ? (active ? (s.bad ? 'bg-badsoft text-bad font-semibold' : 'bg-soft text-ink font-semibold') : 'bg-bg border border-line') : ''}`}>
                    {s.cells[c] || ''}
                  </div>
                ))}
                <div className={`my-0.5 rounded-lg px-2.5 py-2 text-right font-mono text-[13px] font-semibold transition-all duration-300 ${!shown ? 'opacity-20' : ''} ${active ? (s.bad ? 'text-bad' : 'text-ink') : 'text-muted'}`}>{s.db}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* what this step means */}
      <div key={i} className={`a-rise rounded-xl px-4 py-3 text-[15px] leading-snug ${cur.bad ? 'bg-badsoft' : 'bg-bg border border-line'}`}>
        <span className={`font-mono text-[12px] font-semibold mr-2 ${cur.bad ? 'text-bad' : 'text-accent'}`}>{cur.t}</span>
        <span className={cur.bad ? 'text-bad font-semibold' : ''}>{cur.note}</span>
      </div>
      {i === last && verdict && <p className="a-pop text-[14px] font-semibold text-good text-center">{verdict}</p>}

      <div className="flex items-center gap-2">
        <button onClick={() => { setPlaying(false); setI(Math.max(0, i - 1)); }} disabled={i === 0} className="btn btn-ghost !min-h-9 h-9 text-[13px]" aria-label="Previous step">←</button>
        <button onClick={() => { setPlaying(false); setI(Math.min(last, i + 1)); }} disabled={i === last} className="btn btn-primary !min-h-9 h-9 text-[13px]">Next step →</button>
        <button onClick={playing ? () => setPlaying(false) : play} className="btn btn-quiet !min-h-9 h-9 text-[13px]">{playing ? 'Pause' : i === last ? 'Replay' : 'Play all'}</button>
        <span className="ml-auto flex gap-1.5" aria-hidden>{steps.map((_, k) => <span key={k} className={`w-2 h-2 rounded-full transition-colors ${k <= i ? 'bg-accent' : 'bg-line'}`} />)}</span>
      </div>
    </div>
  );
}
