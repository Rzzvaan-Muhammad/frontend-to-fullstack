'use client';
import { useEffect, useState } from 'react';
import { addLog, lessonState, touch, update, useProgress } from '../lib/progress';

export function MarkRead({ lessonId, sectionId }: { lessonId: string; sectionId: string }) {
  const p = useProgress();
  const done = !!lessonState(p, lessonId).read?.[sectionId];
  return (
    <div className="mt-5">
      <button
        onClick={() => update((q) => { const l = touch(q, lessonId); l.read = { ...(l.read ?? {}), [sectionId]: !done }; })}
        className={`btn ${done ? 'btn-dark' : 'btn-light'} text-sm`}
        aria-pressed={done}
      >
        {done ? '✓ Read' : 'Mark as read'}
      </button>
    </div>
  );
}

export function LessonToc({ lessonId, items }: { lessonId: string; items: { id: string; title: string }[] }) {
  const p = useProgress();
  const l = lessonState(p, lessonId);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState('');
  useEffect(() => {
    const obs = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setActive(e.target.id); }, { rootMargin: '-30% 0px -60% 0px' });
    items.forEach((i) => { const el = document.getElementById(i.id); if (el) obs.observe(el); });
    return () => obs.disconnect();
  }, [items]);
  const mark = (id: string) => {
    if (id === 'practice') return l.practice && l.practice.passed >= l.practice.total && l.practice.total > 0;
    if (id === 'check') return Object.values(l.answers ?? {}).some((a) => typeof a.score === 'number');
    return !!l.read?.[id];
  };
  return (
    <div className="card p-3 lg:p-4">
      <button className="lg:hidden w-full flex items-center justify-between font-black px-1 py-1" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>On this page</span><span>{open ? '−' : '+'}</span>
      </button>
      <p className="hidden lg:block font-black px-1 mb-2">On this page</p>
      <ol className={`${open ? 'block' : 'hidden'} lg:block space-y-0.5 mt-2 lg:mt-0 max-h-[70vh] overflow-y-auto`}>
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} onClick={() => setOpen(false)} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm leading-snug ${active === i.id ? 'bg-wash font-bold' : 'hover:bg-wash'}`}>
              <span className={`mt-0.5 inline-grid place-items-center w-4 h-4 shrink-0 rounded-full border-2 text-[9px] ${mark(i.id) ? 'bg-ink border-ink text-lime' : 'border-line'}`}>{mark(i.id) ? '✓' : ''}</span>
              <span>{i.title.replace(/^\d+\.\s*/, '')}</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function LessonStatusBar({ lessonId, sectionIds, questionCount }: { lessonId: string; sectionIds: string[]; questionCount: number }) {
  const p = useProgress();
  const l = lessonState(p, lessonId);
  const read = sectionIds.filter((s) => l.read?.[s]).length;
  const graded = Object.values(l.answers ?? {}).filter((a) => typeof a.score === 'number').length;
  const pr = l.practice;
  const cells = [
    { label: 'Read', value: `${read}/${sectionIds.length}`, ok: read === sectionIds.length },
    { label: 'Practice', value: pr ? `${pr.passed}/${pr.total}` : '–', ok: !!pr && pr.passed >= pr.total && pr.total > 0 },
    { label: 'Questions', value: `${graded}/${questionCount}`, ok: graded >= questionCount },
  ];
  return (
    <div className="mt-5 grid grid-cols-3 gap-2">
      {cells.map((c) => (
        <div key={c.label} className={`rounded-2xl border-2 px-3 py-2 ${c.ok ? 'border-ink bg-ink text-white' : 'border-line'}`}>
          <p className="text-[11px] font-extrabold uppercase tracking-wider opacity-70">{c.label}</p>
          <p className="text-xl font-black tabular-nums">{c.value}</p>
        </div>
      ))}
    </div>
  );
}

export function CompleteLesson({ lessonId, sectionIds, questionCount }: { lessonId: string; sectionIds: string[]; questionCount: number }) {
  const p = useProgress();
  const l = lessonState(p, lessonId);
  const graded = Object.values(l.answers ?? {}).filter((a) => typeof a.score === 'number');
  const score = graded.reduce((s, a) => s + (a.score ?? 0), 0), max = graded.reduce((s, a) => s + (a.max ?? 0), 0);
  const done = !!l.completed;
  return (
    <div className={`mt-10 card p-5 sm:p-6 ${done ? 'bg-ink text-white' : ''}`}>
      <h3 className="text-2xl font-black">{done ? 'Lesson complete' : 'Finish the lesson'}</h3>
      <p className={`mt-1 ${done ? 'text-white/80' : 'text-muted'}`}>
        {graded.length ? `Check questions: ${score}/${max}. ` : ''}
        {done ? 'It counts on your dashboard. You can come back and improve your answers any time.' : 'When the practice passes and you have graded your answers, mark it complete. Nothing is locked: you can also mark it now and come back.'}
      </p>
      <button
        className={`btn mt-4 ${done ? 'btn-light' : 'btn-dark'}`}
        onClick={() => update((q) => {
          const s = touch(q, lessonId);
          if (s.completed) { delete s.completed; addLog(q, lessonId, 'marked not complete'); }
          else { s.completed = new Date().toISOString(); addLog(q, lessonId, `completed${graded.length ? ` · questions ${score}/${max}` : ''}${s.practice ? ` · practice ${s.practice.passed}/${s.practice.total}` : ''}`); }
          void sectionIds; void questionCount;
        })}
      >
        {done ? 'Mark as not complete' : 'Mark lesson complete'}
      </button>
    </div>
  );
}
