'use client';
import { useState } from 'react';
import { addLog, lessonState, touch, update, useProgress, type AnswerState } from '../lib/progress';
import type { Question } from '../lib/content';

function aiPrompt(lessonTitle: string, q: Question, answer: string) {
  return [
    `You are a strict senior backend engineer grading an interview answer. Lesson: ${lessonTitle}.`,
    'Grade on MECHANISM, not symptom: "it gets slow" scores 0; naming what the database/runtime actually does (locks, snapshots, plans, connections) scores.',
    '', `QUESTION:\n${q.plain}`, '', `MY ANSWER:\n${answer || '(empty)'}`, '',
    `MARKING GUIDE (${q.max} points):`, ...q.guide.map((g) => `- ${g.pts} pt(s): ${g.text}`), '',
    `MODEL ANSWER (for you, the grader):\n${q.answerPlain}`, '',
    'Reply with: 1) a score per marking-guide point and the total, 2) what I got right in one line, 3) exactly what is missing or wrong, at mechanism level, 4) a corrected answer in 4-6 plain sentences I can memorise.',
  ].join('\n');
}

const PATTERN = ['First ___ happens', 'so ___', 'Then ___, which ___', "That's why ___"];

export function OneQuestion({ lessonId, lessonTitle, q }: { lessonId: string; lessonTitle: string; q: Question }) {
  const p = useProgress();
  const a: AnswerState = lessonState(p, lessonId).answers?.[`Q${q.n}`] ?? {};
  const [copied, setCopied] = useState(false);
  const checked = a.checked ?? [];
  const scoreNow = q.guide.reduce((s, g, i) => s + (checked.includes(i) ? g.pts : 0), 0);
  const set = (fn: (x: AnswerState) => void) => update((st) => { const l = touch(st, lessonId); const ans = (l.answers ??= {}); fn((ans[`Q${q.n}`] ??= {})); });

  return (
    <div className="mt-4 grid lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
      <section className="min-w-0 flex flex-col gap-4">
        <div className="a-rise prose !text-[20px] sm:!text-[22px] !leading-snug font-display font-semibold [&_p]:my-0" dangerouslySetInnerHTML={{ __html: q.html }} />
        <label className="a-rise d1 flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-muted">Your answer</span>
          <textarea className="answer" value={a.text ?? ''} onChange={(e) => set((x) => { x.text = e.target.value; })} placeholder="First ___ happens, so ___. Then ___ runs, which ___. That's why ___." />
        </label>
        <div className="a-rise d2 flex flex-wrap items-center gap-2"><span className="text-[13px] text-muted">Pattern:</span>{PATTERN.map((t) => <span key={t} className="chip border border-line font-medium">{t}</span>)}</div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost" onClick={() => set((x) => { x.revealed = !x.revealed; })}>{a.revealed ? 'Hide model answer' : 'Reveal model answer'}</button>
          <button className="btn btn-quiet" onClick={() => { navigator.clipboard?.writeText(aiPrompt(lessonTitle, q, a.text ?? '')); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
            {copied ? 'Copied: paste it into any AI chat' : 'Copy prompt for an AI second opinion'}
          </button>
        </div>
        {a.revealed && (
          <div className="a-rise rounded-2xl bg-surface p-4 sm:p-5">
            <p className="eyebrow text-muted">Model answer</p>
            <div className="prose mt-2 !text-[15px]" dangerouslySetInnerHTML={{ __html: q.answerHtml }} />
          </div>
        )}
      </section>
      <aside className={`card p-4 sm:p-5 lg:sticky lg:top-24 transition-opacity ${a.revealed ? '' : 'opacity-60'}`}>
        <p className="font-display font-semibold">Grade yourself</p>
        {!a.revealed && <p className="text-[13px] text-muted mt-1">Reveal the model answer first, then tick only what your answer really explains.</p>}
        <ul className="mt-3 space-y-3">
          {q.guide.map((g, i) => (
            <li key={i}>
              <label className={`flex items-start gap-3 text-sm leading-snug ${a.revealed ? 'cursor-pointer' : ''}`}>
                <input type="checkbox" disabled={!a.revealed} className="mt-0.5 w-[18px] h-[18px] shrink-0" style={{ accentColor: 'var(--accent)' }} checked={checked.includes(i)}
                  onChange={(e) => set((x) => { const c = new Set(x.checked ?? []); e.target.checked ? c.add(i) : c.delete(i); x.checked = [...c].sort(); })} />
                <span><strong className="tabular-nums">{g.pts} pt{g.pts === 1 ? '' : 's'}</strong> · {g.text}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-4 pt-4 border-t border-line flex items-center gap-2">
          <span className="font-display font-bold text-3xl tabular-nums">{scoreNow}</span><span className="text-muted">/ {q.max}</span>
          <button disabled={!a.revealed} className="btn btn-primary ml-auto" onClick={() => update((st) => {
            const l = touch(st, lessonId); const ans = (l.answers ??= {}); const cur = (ans[`Q${q.n}`] ??= {});
            cur.score = scoreNow; cur.max = q.max; cur.at = new Date().toISOString();
            addLog(st, lessonId, `Q${q.n} self-graded ${scoreNow}/${q.max}`);
          })}>Save score</button>
        </div>
        {typeof a.score === 'number' && <p className="a-rise mt-2 text-[13px] text-muted">Saved {a.score}/{a.max}{a.score / (a.max || 5) < 0.6 ? ' · added to your Revisit list' : ''}</p>}
      </aside>
    </div>
  );
}
