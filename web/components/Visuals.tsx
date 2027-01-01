// The visual kit: small animated pictures that lessons fill with their own numbers.
// Pure CSS animation (globals.css); everything stops under prefers-reduced-motion.
import type { VisualSpec } from '../lib/visuals';
import Timeline from './Timeline';

const mono = 'font-mono text-[12px] font-semibold';

function DB({ color, label, value, valueTone }: { color: string; label: string; value?: string; valueTone?: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5 shrink-0">
      <svg width="58" height="66" viewBox="0 0 64 74" aria-hidden><ellipse cx="32" cy="12" rx="28" ry="10" fill={color} /><path d="M4 12v50c0 5.5 12.5 10 28 10s28-4.5 28-10V12" fill={color} /><ellipse cx="32" cy="12" rx="28" ry="10" fill="none" stroke="var(--bg)" strokeOpacity=".35" strokeWidth="2" /></svg>
      <span className="font-display font-semibold text-sm">{label}</span>
      {value && <code className={`font-mono text-[12px] ${valueTone ?? 'text-muted'}`}>{value}</code>}
    </div>
  );
}

function Race({ lanes, verdict, good }: Extract<VisualSpec, { kind: 'race' }>) {
  const tone = { read: 'bg-soft text-accent', write: 'bg-ink text-bg', wait: 'bg-warnsoft text-warn', ok: 'bg-goodsoft text-good', fail: 'bg-badsoft text-bad' } as const;
  let n = 0;
  return (
    <div className="flex flex-col gap-3 w-full">
      {lanes.map((lane) => (
        <div key={lane.label} className="flex items-center gap-2 min-w-0">
          <span className="w-16 sm:w-24 shrink-0 text-[13px] font-semibold truncate">{lane.label}</span>
          <div className="flex gap-1.5 flex-wrap">
            {lane.steps.map((s, i) => (
              <span key={i} style={{ animationDelay: `${(n++) * 0.18}s`, marginLeft: s.offset ? `${s.offset * 28}px` : undefined }} className={`a-rise rounded-md px-2.5 py-1.5 ${mono} ${tone[s.kind]}`}>{s.text}</span>
            ))}
          </div>
        </div>
      ))}
      {verdict && <p style={{ animationDelay: `${n * 0.18 + 0.2}s` }} className={`a-pop mt-1 font-display font-bold text-lg text-center ${good ? 'text-good' : 'text-bad'}`}>{verdict}</p>}
    </div>
  );
}

function Lock({ resource, holder, waiting, note }: Extract<VisualSpec, { kind: 'lock' }>) {
  return (
    <div className="flex flex-col items-center gap-4 w-full">
      <div className="flex items-center gap-3 flex-wrap justify-center">
        <div className="w-28 h-28 rounded-2xl bg-ink text-bg flex flex-col items-center justify-center gap-1.5 text-center px-2">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
          <span className={mono}>{resource}</span>
          <span className="text-[11px] opacity-75 leading-tight">held by {holder}</span>
        </div>
        <span className="text-muted text-lg">←</span>
        {waiting.map((w, i) => (
          <span key={w + i} style={{ animationDelay: `${i * 0.3}s` }} className={`a-blink rounded-full bg-soft text-accent px-3 h-11 grid place-items-center ${mono}`}>{w}</span>
        ))}
      </div>
      {note && <p className="font-display font-bold text-bad text-center">{note}</p>}
    </div>
  );
}

function Versions({ old, neu, reader, note }: Extract<VisualSpec, { kind: 'versions' }>) {
  return (
    <div className="flex items-center justify-center gap-6 flex-wrap w-full">
      <div className="flex flex-col gap-2.5">
        <div className="a-rise w-52 rounded-xl border border-dashed border-line p-3 opacity-70"><p className={`${mono} line-through`}>{old}</p><p className="text-[12px] text-muted mt-0.5">old version · {reader} reads this</p></div>
        <div className="a-rise d3 w-52 rounded-xl bg-ink text-bg p-3"><p className={mono}>{neu}</p><p className="text-[12px] opacity-75 mt-0.5">new version · not committed yet</p></div>
      </div>
      <div className="flex flex-col items-center gap-1"><span className="w-12 h-12 rounded-full bg-[#BFDBFE] text-[#1E3A8A] grid place-items-center font-display font-bold">{reader[0]}</span><span className="text-[12px] font-bold text-good">{note}</span></div>
    </div>
  );
}

function Counter({ rows }: Extract<VisualSpec, { kind: 'counter' }>) {
  return (
    <div className="flex flex-col gap-4 w-full">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-3">
          <span className={`w-20 shrink-0 ${mono} ${r.good ? 'text-good' : 'text-bad'}`}>{r.label}</span>
          <div className="flex-1 flex gap-[3px] flex-wrap">
            {Array.from({ length: Math.min(r.n, 60) }, (_, i) => <span key={i} style={{ animationDelay: `${i * 0.025}s` }} className={`a-pop w-[5px] h-4 rounded-sm ${r.good ? 'bg-good' : 'bg-bad'}`} />)}
            {r.n > 60 && <span className="text-[11px] text-muted self-center">…</span>}
          </div>
          <span className={`font-display font-bold text-xl tabular-nums ${r.good ? 'text-good' : 'text-bad'}`}>{r.n}</span>
        </div>
      ))}
    </div>
  );
}

function Pool({ size, waiting, wait }: Extract<VisualSpec, { kind: 'pool' }>) {
  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}>
        {Array.from({ length: size }, (_, i) => <span key={i} style={{ animationDelay: `${i * 0.06}s` }} className="a-pop h-10 rounded-lg bg-ink" />)}
      </div>
      <div className="flex items-center gap-2"><span className="text-[13px] text-muted">waiting:</span>
        {Array.from({ length: waiting }, (_, i) => <span key={i} style={{ animationDelay: `${i * 0.2}s` }} className="a-blink w-6 h-6 rounded-full bg-badsoft border-2 border-bad" />)}
        <span className="ml-auto font-display font-bold text-bad">{wait}</span>
      </div>
      <p className="text-[13px] text-muted">{size} seats, all taken: the next request waits for one.</p>
    </div>
  );
}

function Loop({ blocker, stuck }: Extract<VisualSpec, { kind: 'loop' }>) {
  return (
    <div className="flex items-center justify-center gap-6 flex-wrap w-full">
      <div className="relative w-32 h-32">
        <div className="a-spin absolute inset-0 rounded-full border-[3px] border-dashed border-accent" />
        <div className="absolute inset-7 rounded-full bg-bad text-on grid place-items-center text-center font-mono text-[11px] font-bold px-1">{blocker}</div>
      </div>
      <div className="flex flex-col gap-1.5"><span className="text-[12px] text-muted">stuck behind it:</span>{stuck.map((s) => <span key={s} className={mono}>{s}</span>)}</div>
    </div>
  );
}

function Tree({ note }: Extract<VisualSpec, { kind: 'tree' }>) {
  const leaves = [0, 0, 0, 1, 0, 0];
  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <span className={`a-pop rounded-lg bg-accent text-on px-3 py-1.5 ${mono}`}>root</span>
      <div className="flex gap-3"><span className={`a-pop d1 rounded-lg border border-line bg-bg px-3 py-1.5 ${mono}`}>1–25k</span><span className={`a-pop d2 rounded-lg bg-accent text-on px-3 py-1.5 ${mono}`}>25k–50k</span></div>
      <div className="flex gap-1.5">{leaves.map((h, i) => <span key={i} style={{ animationDelay: `${0.3 + i * 0.05}s` }} className={`a-pop w-9 h-6 rounded-md ${h ? 'bg-accent' : 'bg-bg border border-line'}`} />)}</div>
      <p className="font-display font-bold text-center">{note}</p>
    </div>
  );
}

function Bars({ rows, unit }: Extract<VisualSpec, { kind: 'bars' }>) {
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <div className="flex flex-col gap-4 w-full">
      {rows.map((r, i) => (
        <div key={r.label} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[13px]"><span className="font-semibold">{r.label}</span><span className={`font-display font-bold text-lg tabular-nums ${r.good ? 'text-good' : 'text-bad'}`}>{r.value.toLocaleString()} {unit}</span></div>
          <div className="h-3 rounded-full bg-line overflow-hidden"><div style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, animationDelay: `${0.15 + i * 0.25}s` }} className={`a-grow h-3 rounded-full ${r.good ? 'bg-good' : 'bg-bad'}`} /></div>
        </div>
      ))}
    </div>
  );
}

function Queue({ jobs, note }: Extract<VisualSpec, { kind: 'queue' }>) {
  const tone = { done: 'bg-goodsoft text-good', run: 'bg-soft text-accent', wait: 'bg-bg border border-line', retry: 'bg-warnsoft text-warn' } as const;
  return (
    <div className="flex items-center justify-center gap-6 flex-wrap w-full">
      <div className="flex flex-col gap-1.5">{jobs.map((j, i) => <span key={j.text} style={{ animationDelay: `${i * 0.15}s` }} className={`a-rise rounded-lg px-3 py-1.5 ${mono} ${tone[j.state]}`}>{j.text}</span>)}</div>
      <p className="font-display font-bold text-good">{note}</p>
    </div>
  );
}

function Trace({ lines }: Extract<VisualSpec, { kind: 'trace' }>) {
  const palette = ['text-accent', 'text-[#B45309] dark:text-[#FBBF24]', 'text-good'];
  const ids = [...new Set(lines.map((l) => l.id))];
  return (
    <div className="flex flex-col gap-1.5 w-full font-mono text-[12px]">
      {lines.map((l, i) => (
        <span key={i} style={{ animationDelay: `${i * 0.15}s` }} className={`a-rise flex gap-3 rounded-md px-2 py-1.5 ${l.bad ? 'bg-badsoft' : l.good ? 'bg-goodsoft' : ''}`}>
          {l.id && <span className={`font-semibold shrink-0 ${palette[ids.indexOf(l.id) % palette.length]}`}>{l.id}</span>}
          <span className={l.bad ? 'text-bad' : l.good ? 'text-good' : ''}>{l.text}</span>
        </span>
      ))}
    </div>
  );
}

function Replication({ lag, primary, replica }: Extract<VisualSpec, { kind: 'replication' }>) {
  return (
    <div className="flex items-center gap-4 sm:gap-6 w-full">
      <DB color="var(--ink)" label="Primary" value={primary} />
      <div className="flex-1 relative h-0.5 bg-line min-w-[80px]">
        {[0, 0.8, 1.6].map((d) => <span key={d} style={{ animationDelay: `${d}s` }} className="a-travel w-[34px] h-[26px] rounded-md bg-accent text-on font-mono text-[10px] font-semibold grid place-items-center">WAL</span>)}
        <span className="absolute top-5 left-1/2 -translate-x-1/2 font-display font-bold text-lg whitespace-nowrap">{lag}</span>
      </div>
      <DB color="var(--accent)" label="Replica" value={replica} valueTone="text-bad" />
    </div>
  );
}

export default function Visual({ spec }: { spec: VisualSpec }) {
  const body = (() => {
    switch (spec.kind) {
      case 'race': return <Race {...spec} />;
      case 'lock': return <Lock {...spec} />;
      case 'versions': return <Versions {...spec} />;
      case 'counter': return <Counter {...spec} />;
      case 'pool': return <Pool {...spec} />;
      case 'loop': return <Loop {...spec} />;
      case 'tree': return <Tree {...spec} />;
      case 'bars': return <Bars {...spec} />;
      case 'queue': return <Queue {...spec} />;
      case 'trace': return <Trace {...spec} />;
      case 'replication': return <Replication {...spec} />;
      case 'timeline': return <Timeline {...spec} />;
    }
  })();
  return (
    <figure className="a-rise d1 m-0 rounded-[18px] border border-line bg-surface p-5 sm:p-7 min-h-[220px] flex flex-col justify-center gap-4" aria-label={spec.alt}>
      {body}
      {spec.caption && <figcaption className="text-[13px] text-muted text-center">{spec.caption}</figcaption>}
    </figure>
  );
}
