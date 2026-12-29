'use client';
import { useMemo, useState } from 'react';
import { addLog, explainFailures, lessonState, parseCheck, touch, update, useProgress } from '../lib/progress';

const ROW: Record<string, string> = { PASS: 'bg-goodsoft text-good', FAIL: 'bg-badsoft text-bad', TODO: 'bg-surface text-muted', DEMO: 'bg-warnsoft text-warn' };
const LABEL: Record<string, string> = { PASS: 'Pass', FAIL: 'Fail', TODO: 'To do', DEMO: 'Demo' };

export default function Checker({ lessonId, command, explain }: { lessonId: string; command: string; explain: [string, string][] }) {
  const p = useProgress();
  const saved = lessonState(p, lessonId).practice;
  const [raw, setRaw] = useState('');
  const [copied, setCopied] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const parsed = useMemo(() => (raw.trim() ? parseCheck(raw) : null), [raw]);
  const hits = useMemo(() => (parsed ? explainFailures(parsed.failedLines, explain) : []), [parsed, explain]);
  const allPass = !!parsed && parsed.total > 0 && parsed.passed >= parsed.total;

  const save = () => {
    if (!parsed) return;
    update((q) => {
      const l = touch(q, lessonId);
      l.practice = { passed: parsed.passed, total: parsed.total, at: new Date().toISOString(), raw: raw.slice(0, 8000) };
      addLog(q, lessonId, `practice ${parsed.passed}/${parsed.total} steps passing`);
    });
    setJustSaved(true); setTimeout(() => setJustSaved(false), 1800);
  };
  const manual = () => update((q) => {
    const l = touch(q, lessonId);
    l.practice = { passed: 1, total: 1, at: new Date().toISOString(), manual: true };
    addLog(q, lessonId, 'practice marked done by hand');
  });

  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display font-semibold text-lg">Your check result</h2>
        {saved && <span className={`chip ${saved.manual || saved.passed >= saved.total ? 'bg-goodsoft text-good' : 'bg-surface text-muted'}`}>Saved {saved.manual ? 'done' : `${saved.passed}/${saved.total}`}</span>}
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-surface px-3 py-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2" aria-hidden><path d="M4 17l6-6-6-6M12 19h8" /></svg>
        <code className="font-mono text-[13px] flex-1 truncate">{command}</code>
        <button className="btn btn-ghost !min-h-8 h-8 !px-3 text-[13px]" onClick={() => { navigator.clipboard?.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <textarea className="paste mt-3" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={'Paste everything the check printed, e.g.\n\n✅ PASS  2  …\n❌ FAIL  3  …\n\n1/2 steps passing'} aria-label="Paste the check output" />

      {parsed && (
        <div className="mt-3 flex flex-col gap-2">
          {parsed.steps.length === 0 && <p className="text-sm text-muted">No ✅ / ❌ / ⬜ lines found. Paste the whole output, icons included.</p>}
          {parsed.steps.map((s, i) => (
            <div key={i} style={{ animationDelay: `${i * 0.06}s` }} className={`a-rise rounded-xl px-3 py-2.5 text-sm ${ROW[s.status]}`}>
              <p className="font-semibold">{LABEL[s.status]} · <span className="text-ink font-medium">{s.title}</span></p>
              {s.status === 'TODO' && <p className="text-[13px] text-muted mt-0.5">Not started: the TODO stub still returns 501. The hints are in the comment above it.</p>}
              {s.status === 'DEMO' && <p className="text-[13px] text-muted mt-0.5">The bug, on purpose: these numbers are your "before".</p>}
            </div>
          ))}
          {hits.length > 0 && (
            <div className="a-rise rounded-xl border border-line p-4">
              <p className="eyebrow text-accent">What this means</p>
              <ul className="mt-2 space-y-3 text-sm">
                {hits.map((h, i) => <li key={i}><code className="font-mono text-[12px] text-muted break-all">{h.line.slice(0, 160)}</code><br /><span className="font-semibold">{h.meaning}</span></li>)}
              </ul>
            </div>
          )}
          {parsed.failedLines.length > 0 && hits.length === 0 && <p className="text-[13px] text-muted">Each ✗ line says what was expected ("want …"); the line under it is a hint.</p>}
          <div className="flex items-center gap-3 pt-1">
            <p className="font-display font-bold text-3xl tabular-nums">{parsed.passed}/{parsed.total}</p>
            <span className="text-muted text-sm">steps passing{allPass ? ' 🎉' : ''}</span>
            <button className="btn btn-primary ml-auto" onClick={save}>{justSaved ? 'Saved ✓' : 'Save result'}</button>
          </div>
        </div>
      )}
      {!/:check/.test(command) && (
        <button className="mt-3 text-[13px] text-muted underline underline-offset-4 hover:text-ink" onClick={manual}>This practice prints no "N/M steps passing" line: mark it done</button>
      )}
    </div>
  );
}
