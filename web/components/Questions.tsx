'use client';
import { useState } from 'react';
import { addLog, lessonState, touch, update, useProgress } from '../lib/progress';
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

function OneQuestion({ lessonId, lessonTitle, q }: { lessonId: string; lessonTitle: string; q: Question }) {
  const p = useProgress();
  const a = lessonState(p, lessonId).answers?.[`Q${q.n}`] ?? {};
  const [copied, setCopied] = useState(false);
  const checked = a.checked ?? [];
  const scoreNow = q.guide.reduce((s, g, i) => s + (checked.includes(i) ? g.pts : 0), 0);
  const set = (fn: (x: NonNullable<ReturnType<typeof lessonState>['answers']>[string]) => void) =>
    update((st) => { const l = touch(st, lessonId); const ans = (l.answers ??= {}); const cur = (ans[`Q${q.n}`] ??= {}); fn(cur); });

  return (
    <div className="card p-4 sm:p-6 mt-6">
      <div className="flex items-start gap-3">
        <span className="shrink-0 inline-grid place-items-center w-10 h-10 rounded-xl bg-ink text-lime font-black">Q{q.n}</span>
        <div className="prose min-w-0 flex-1 [&>p:first-child]:mt-1" dangerouslySetInnerHTML={{ __html: q.html }} />
      </div>
      <textarea
        className="answer mt-4"
        value={a.text ?? ''}
        onChange={(e) => set((x) => { x.text = e.target.value; })}
        placeholder="First ___ happens, so ___. Then ___ runs, which ___. That's why ___."
        aria-label={`Your answer to question ${q.n}`}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-dark" onClick={() => set((x) => { x.revealed = !x.revealed; })}>{a.revealed ? 'Hide model answer' : 'Reveal model answer'}</button>
        <button className="btn btn-light" onClick={() => { navigator.clipboard?.writeText(aiPrompt(lessonTitle, q, a.text ?? '')); setCopied(true); setTimeout(() => setCopied(false), 1800); }}>
          {copied ? '✓ Copied: paste it into any AI chat' : 'Copy AI prompt'}
        </button>
      </div>
      {a.revealed && (
        <div className="mt-5 grid gap-4">
          <div className="rounded-2xl bg-wash p-4 sm:p-5">
            <p className="chip bg-ink text-white">Model answer</p>
            <div className="prose mt-2" dangerouslySetInnerHTML={{ __html: q.answerHtml }} />
          </div>
          {q.guide.length > 0 && (
            <div className="rounded-2xl border-2 border-ink p-4 sm:p-5">
              <p className="font-black">Marking guide: tick what your answer really explains</p>
              <ul className="mt-3 space-y-2">
                {q.guide.map((g, i) => (
                  <li key={i}>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input type="checkbox" className="mt-1 w-5 h-5 accent-black shrink-0" checked={checked.includes(i)}
                        onChange={(e) => set((x) => { const c = new Set(x.checked ?? []); e.target.checked ? c.add(i) : c.delete(i); x.checked = [...c].sort(); })} />
                      <span><strong className="tabular-nums">{g.pts} pt{g.pts === 1 ? '' : 's'}</strong> · {g.text}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <p className="text-2xl font-black tabular-nums">{scoreNow}/{q.max}</p>
                <button className="btn btn-lime" onClick={() => update((st) => {
                  const l = touch(st, lessonId); const ans = (l.answers ??= {}); const cur = (ans[`Q${q.n}`] ??= {});
                  cur.score = scoreNow; cur.max = q.max; cur.at = new Date().toISOString();
                  addLog(st, lessonId, `Q${q.n} self-graded ${scoreNow}/${q.max}`);
                })}>Save score</button>
                {typeof a.score === 'number' && <span className="text-sm text-muted">Saved: {a.score}/{a.max}{a.score / (a.max || 5) < 0.6 ? ' · added to your Revisit list' : ''}</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Questions({ lessonId, lessonTitle, questions }: { lessonId: string; lessonTitle: string; questions: Question[] }) {
  return <>{questions.map((q) => <OneQuestion key={q.n} lessonId={lessonId} lessonTitle={lessonTitle} q={q} />)}</>;
}
