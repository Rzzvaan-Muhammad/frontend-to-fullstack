'use client';
import { useMemo, useState } from 'react';
import { addLog, explainFailures, lessonState, parseCheck, touch, update, useProgress } from '../lib/progress';

const COLORS: Record<string, string> = { PASS: 'bg-[#e6f6ee] border-good', FAIL: 'bg-[#fdebe7] border-bad', TODO: 'bg-wash border-line', DEMO: 'bg-[#fff6d6] border-[#e0b400]' };

export default function Checker({ lessonId, command, explain }: { lessonId: string; command: string; explain: [string, string][] }) {
  const p = useProgress();
  const saved = lessonState(p, lessonId).practice;
  const [raw, setRaw] = useState('');
  const [copied, setCopied] = useState(false);
  const parsed = useMemo(() => (raw.trim() ? parseCheck(raw) : null), [raw]);
  const hits = useMemo(() => (parsed ? explainFailures(parsed.failedLines, explain) : []), [parsed, explain]);

  const save = () => {
    if (!parsed) return;
    update((q) => {
      const l = touch(q, lessonId);
      l.practice = { passed: parsed.passed, total: parsed.total, at: new Date().toISOString(), raw: raw.slice(0, 8000) };
      addLog(q, lessonId, `practice ${parsed.passed}/${parsed.total} steps passing`);
    });
  };
  const manual = () => update((q) => {
    const l = touch(q, lessonId);
    l.practice = { passed: 1, total: 1, at: new Date().toISOString(), manual: true };
    addLog(q, lessonId, 'practice marked done by hand');
  });

  return (
    <div className="mt-8 rounded-2xl bg-ink text-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-lg font-black">Checker</p>
          <p className="text-sm text-white/70">Run the check, copy everything it prints, paste it here.</p>
        </div>
        <button className="btn btn-lime text-sm" onClick={() => { navigator.clipboard?.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          <code className="font-mono">{command}</code> {copied ? '✓' : '⧉'}
        </button>
      </div>
      <textarea className="paste mt-4" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={`$ ${command}\n\n✅ PASS  2  …\n❌ FAIL  3  …\n\n1/2 steps passing`} aria-label="Paste the checker output" />

      {parsed && (
        <div className="mt-4 space-y-2">
          {parsed.steps.length === 0 && <p className="text-sm text-white/80">No ✅ / ❌ / ⬜ lines found. Paste the whole output, including the icons.</p>}
          {parsed.steps.map((s, i) => (
            <div key={i} className={`rounded-xl border-2 px-3 py-2 text-ink ${COLORS[s.status]}`}>
              <p className="font-bold text-sm">{s.icon} {s.status} · {s.title}</p>
              {s.status === 'TODO' && <p className="text-sm mt-1">Not started yet: the TODO stub is still in place (HTTP 501). Read the hints in the comment above it.</p>}
              {s.status === 'DEMO' && <p className="text-sm mt-1">The bug, on purpose. Read the numbers: they're the "before" you're about to fix.</p>}
            </div>
          ))}
          {hits.length > 0 && (
            <div className="rounded-xl bg-white text-ink p-4">
              <p className="font-black">What the ❌ lines mean</p>
              <ul className="mt-2 space-y-3 text-sm">
                {hits.map((h, i) => (
                  <li key={i}><code className="font-mono text-xs bg-wash px-1 rounded break-all">{h.line.slice(0, 160)}</code><br /><strong>→ {h.meaning}</strong></li>
                ))}
              </ul>
            </div>
          )}
          {parsed.failedLines.length > 0 && hits.length === 0 && (
            <p className="text-sm text-white/80">Each ✗ line says what was expected ("want …") and the next line gives a hint. Compare with the table above the checker.</p>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <p className="text-2xl font-black tabular-nums">{parsed.passed}/{parsed.total} <span className="text-base font-bold text-white/70">steps passing{parsed.passed >= parsed.total && parsed.total > 0 ? ' 🎉' : ''}</span></p>
            <button className="btn btn-lime" onClick={save}>Save result</button>
          </div>
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-white/20 flex flex-wrap items-center gap-3 text-sm">
        {saved ? <span>Saved: <strong>{saved.manual ? 'done (marked by hand)' : `${saved.passed}/${saved.total} steps`}</strong> on {new Date(saved.at).toLocaleDateString()}</span> : <span className="text-white/70">No result saved yet.</span>}
        {!/:check/.test(command) && <button className="underline underline-offset-4 text-white/80 hover:text-white" onClick={manual}>This practice has no "N/M steps passing" line: mark it done when you've finished</button>}
      </div>
    </div>
  );
}
