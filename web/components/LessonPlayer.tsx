'use client';
// A lesson as three guided steps: Learn (one idea per screen) → Practice (checker) → Check (one question at a time).
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Question, Section } from '../lib/content';
import type { VisualSpec } from '../lib/visuals';
import { addLog, lessonState, touch, update, useProgress } from '../lib/progress';
import Visual from './Visuals';
import Checker from './Checker';
import { OneQuestion } from './Questions';
import FillTable from './FillTable';
import { ThemeToggle } from './Chrome';

type Step = 'learn' | 'practice' | 'check';
type Props = {
  id: string; title: string; tier: number; tierName: string; tierColor: string; minutes: number;
  practicePath: string; check: string; remember: string;
  sections: Section[]; practiceHtml: string; explain: [string, string][];
  checkIntroHtml: string; fillAnswerHtml: string; hasFill: boolean; questions: Question[];
  visual: VisualSpec | null; prev: { slug: string; label: string } | null; next: { slug: string; label: string } | null;
};

const STEPS: { key: Step; label: string }[] = [{ key: 'learn', label: 'Learn' }, { key: 'practice', label: 'Practice' }, { key: 'check', label: 'Check' }];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const cleanTitle = (t: string) => cap(t.replace(/^\d+\.\s*/, '').replace(/^Idea \d+:\s*/i, ''));

function parseHash(h: string, ideas: number, qs: number): { step: Step; i: number } {
  const m = h.replace(/^#/, '').match(/^(learn|practice|check)(?:-(\d+))?$/);
  if (!m) return { step: 'learn', i: 0 };
  const n = Math.max(0, Number(m[2] ?? 1) - 1);
  return { step: m[1] as Step, i: m[1] === 'learn' ? Math.min(n, ideas - 1) : m[1] === 'check' ? Math.min(n, qs) : 0 };
}

export default function LessonPlayer(p: Props) {
  const prog = useProgress();
  const st = lessonState(prog, p.id);
  const pages = (p.hasFill ? 1 : 0) + p.questions.length; // check pages before the finish screen
  const [step, setStep] = useState<Step>('learn');
  const [idea, setIdea] = useState(0);
  const [qi, setQi] = useState(0);
  const [dir, setDir] = useState<'a-rise' | 'a-fwd' | 'a-back'>('a-rise');
  const [details, setDetails] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);

  useEffect(() => {
    const apply = () => {
      const h = parseHash(window.location.hash, p.sections.length, pages);
      setStep(h.step);
      if (h.step === 'learn') setIdea(h.i);
      if (h.step === 'check') setQi(h.i);
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, [p.sections.length, pages]);

  const go = useCallback((s: Step, i = 0, d: typeof dir = 'a-fwd') => {
    setDir(d); setDetails(false); setOutlineOpen(false); setStep(s);
    if (s === 'learn') setIdea(i);
    if (s === 'check') setQi(i);
    history.replaceState(null, '', `#${s}${s === 'practice' ? '' : `-${i + 1}`}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const markRead = (sid: string) => update((q) => { const l = touch(q, p.id); l.read = { ...(l.read ?? {}), [sid]: true }; });

  const readCount = p.sections.filter((s) => st.read?.[s.id]).length;
  const practiceDone = !!st.practice && st.practice.total > 0 && st.practice.passed >= st.practice.total;
  const graded = Object.values(st.answers ?? {}).filter((a) => typeof a.score === 'number').length;
  const pct = (readCount / Math.max(1, p.sections.length)) * 40 + (practiceDone ? 30 : 0) + (graded / Math.max(1, p.questions.length)) * 30;
  const stepDone: Record<Step, boolean> = { learn: readCount === p.sections.length, practice: practiceDone, check: graded >= p.questions.length };
  const stepCount: Record<Step, string> = { learn: `${idea + 1}/${p.sections.length}`, practice: st.practice ? `${st.practice.passed}/${st.practice.total}` : '', check: graded ? `${graded}/${p.questions.length}` : '' };

  const sec = p.sections[idea];
  const isLastIdea = idea === p.sections.length - 1;
  const nextIdea = () => { markRead(sec.id); isLastIdea ? go('practice') : go('learn', idea + 1, 'a-fwd'); };
  const prevIdea = () => { if (idea > 0) go('learn', idea - 1, 'a-back'); };

  // how one idea is shown: picture-first, full (code/tables), or caption + details
  const markerIdea = p.sections.findIndex((s) => s.visualAt);
  const mode: 'inline' | 'visual' | 'full' | 'brief' = useMemo(() => {
    if (sec.visualAt && p.visual) return 'inline';
    if (idea === 0 && p.visual && markerIdea < 0) return 'visual';
    if (sec.rich || sec.textLength < 700 || !sec.caption) return 'full';
    return 'brief';
  }, [idea, p.visual, sec, markerIdea]);
  const rememberLine = cap(sec.remember || (idea === 0 ? p.remember : ''));

  return (
    <div className="min-h-screen flex flex-col">
      {/* top bar */}
      <header className="sticky top-0 z-30 bg-bg/95 backdrop-blur border-b border-line">
        <div className="h-16 px-3 sm:px-6 flex items-center gap-3 sm:gap-5">
          <Link href="/lessons/" aria-label="All lessons" className="btn btn-ghost !px-0 w-10 !min-h-10 h-10 shrink-0">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
          </Link>
          <div className="min-w-0 leading-tight">
            <p className="text-[12px] text-muted truncate"><span className="inline-block w-2 h-2 rounded-sm mr-1.5 align-middle" style={{ background: p.tierColor }} />Tier {p.tier} · {p.tierName}</p>
            <p className="font-display font-semibold text-[15px] truncate">{p.id} · {p.title}</p>
          </div>
          <nav aria-label="Lesson steps" className="hidden md:flex mx-auto items-center gap-1 bg-surface border border-line rounded-full p-1">
            {STEPS.map((s, i) => (
              <button key={s.key} onClick={() => go(s.key, 0, 'a-rise')} aria-current={step === s.key ? 'step' : undefined}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors ${step === s.key ? 'bg-ink text-bg' : stepDone[s.key] ? 'text-good hover:bg-bg' : 'text-muted hover:text-ink'}`}>
                <span className="text-[12px] opacity-70">{stepDone[s.key] && step !== s.key ? '✓' : i + 1}</span>{s.label}
                {stepCount[s.key] && step === s.key && <span className="text-[12px] opacity-70 tabular-nums">{stepCount[s.key]}</span>}
              </button>
            ))}
          </nav>
          <div className="ml-auto md:ml-0"><ThemeToggle /></div>
        </div>
        <nav aria-label="Lesson steps" className="md:hidden grid grid-cols-3 gap-1 mx-3 mb-2 bg-surface rounded-xl p-1">
          {STEPS.map((s) => (
            <button key={s.key} onClick={() => go(s.key, 0, 'a-rise')} className={`rounded-lg py-2 text-sm font-semibold transition-colors ${step === s.key ? 'bg-ink text-bg' : stepDone[s.key] ? 'text-good' : 'text-muted'}`}>{stepDone[s.key] && step !== s.key ? '✓ ' : ''}{s.label}</button>
          ))}
        </nav>
        <div className="h-[3px] bg-line"><div className="h-[3px] bg-accent transition-[width] duration-500" style={{ width: `${Math.round(pct)}%` }} /></div>
      </header>

      {step === 'learn' && (
        <div className="flex-1 flex">
          <aside className="hidden lg:block w-64 shrink-0 border-r border-line px-3 py-6">
            <Outline sections={p.sections} read={st.read ?? {}} current={idea} onPick={(i) => go('learn', i, i > idea ? 'a-fwd' : 'a-back')} />
          </aside>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="lg:hidden px-4 pt-3">
              <button onClick={() => setOutlineOpen(!outlineOpen)} aria-expanded={outlineOpen} className="w-full flex items-center justify-between rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">
                <span>Idea {idea + 1} of {p.sections.length}</span><span className="text-muted">{outlineOpen ? 'Hide ideas' : 'All ideas'}</span>
              </button>
              {outlineOpen && <div className="a-rise mt-2 rounded-xl border border-line p-2"><Outline sections={p.sections} read={st.read ?? {}} current={idea} onPick={(i) => go('learn', i, i > idea ? 'a-fwd' : 'a-back')} /></div>}
            </div>
            <article key={`${idea}`} className={`${dir} w-full max-w-[860px] mx-auto px-4 sm:px-8 pt-6 sm:pt-9 pb-32`}>
              <p className="hidden lg:block text-[13px] font-semibold text-accent">Idea {idea + 1} of {p.sections.length}</p>
              <h1 className="mt-1.5 font-display font-bold text-[28px] sm:text-[36px] leading-[1.15] tracking-tight">{cleanTitle(sec.title)}</h1>
              {mode === 'brief' && <p className="mt-2 text-[17px] text-muted leading-relaxed">{sec.caption}</p>}
              {mode === 'visual' && <div className="prose mt-4 a-rise" dangerouslySetInnerHTML={{ __html: sec.html }} />}
              {mode === 'visual' && p.visual && <div className="mt-6"><Visual spec={p.visual} /></div>}
              {(mode === 'brief' || mode === 'visual') && rememberLine && (
                <div className="a-rise d2 mt-6 rounded-2xl bg-soft px-5 py-4 flex gap-3">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" aria-hidden className="shrink-0 mt-0.5"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" /></svg>
                  <div><p className="eyebrow text-accent">Remember in one line</p><p className="mt-1 font-semibold leading-snug">{rememberLine}</p></div>
                </div>
              )}
              {mode === 'brief' && (
                <div className="mt-5">
                  <button onClick={() => setDetails(!details)} aria-expanded={details} className="btn btn-ghost text-sm">
                    {details ? 'Hide the details' : 'Read the details'}
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className={`transition-transform ${details ? 'rotate-180' : ''}`}><path d="M6 9l6 6 6-6" /></svg>
                  </button>
                  {details && <div className="a-rise prose mt-4" dangerouslySetInnerHTML={{ __html: sec.html }} />}
                </div>
              )}
              {mode === 'full' && <div className="prose mt-4 a-rise d1" dangerouslySetInnerHTML={{ __html: sec.html }} />}
              {mode === 'inline' && sec.visualAt && p.visual && (
                <>
                  <div className="prose mt-4 a-rise" dangerouslySetInnerHTML={{ __html: sec.visualAt[0] }} />
                  <div className="my-6"><Visual spec={p.visual} /></div>
                  <div className="prose a-rise d2" dangerouslySetInnerHTML={{ __html: sec.visualAt[1] }} />
                </>
              )}
              <ExplainButton lesson={`${p.id} · ${p.title}`} title={cleanTitle(sec.title)} text={sec.text} />
            </article>
            <footer className="fixed bottom-0 left-0 right-0 lg:left-64 z-20 border-t border-line bg-bg/95 backdrop-blur">
              <div className="max-w-[860px] mx-auto px-4 sm:px-8 py-3 flex items-center gap-2 pb-[max(12px,env(safe-area-inset-bottom))]">
                <button onClick={prevIdea} disabled={idea === 0} className="btn btn-ghost" aria-label="Previous idea"><span aria-hidden>←</span><span className="hidden sm:inline">Previous</span></button>
                <span className="hidden sm:inline ml-auto text-[13px] text-muted tabular-nums">{readCount}/{p.sections.length} read</span>
                <button onClick={nextIdea} className="btn btn-primary ml-auto sm:ml-3 flex-1 sm:flex-none">{isLastIdea ? 'Start practice →' : 'Got it, next idea →'}</button>
              </div>
            </footer>
          </div>
        </div>
      )}

      {step === 'practice' && (
        <div key="practice" className="a-rise flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-32 grid lg:grid-cols-[minmax(0,1fr)_440px] gap-8">
          <section className="min-w-0">
            <p className="text-[13px] font-semibold text-accent">Practice · about {Math.max(30, Math.round(p.minutes / 3 / 5) * 5)} min</p>
            <h1 className="mt-1.5 font-display font-bold text-[28px] sm:text-[32px] leading-tight tracking-tight">Build it, break it, fix it</h1>
            <p className="mt-2 text-muted">Code lives in <code className="font-mono text-ink text-[14px]">{p.practicePath}</code></p>
            <div className="prose mt-4" dangerouslySetInnerHTML={{ __html: p.practiceHtml.replace(/<h2/g, '<h3').replace(/<\/h2>/g, '</h3>') }} />
          </section>
          <aside className="lg:sticky lg:top-24 self-start min-w-0">
            <Checker lessonId={p.id} command={p.check} explain={p.explain} />
            <button onClick={() => go('check', 0)} className="btn btn-ghost w-full mt-4">Next: Check questions →</button>
          </aside>
        </div>
      )}

      {step === 'check' && (
        <div className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-32">
          {qi < pages ? (
            <div key={`q${qi}`} className={dir}>
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-semibold text-accent">{p.hasFill && qi === 0 ? 'Warm-up' : `Question ${qi + (p.hasFill ? 0 : 1)} of ${p.questions.length}`}</span>
                <span className="flex gap-1">{Array.from({ length: pages }, (_, i) => <span key={i} className={`w-7 h-1 rounded-full ${i < qi ? 'bg-good' : i === qi ? 'bg-accent' : 'bg-line'}`} />)}</span>
              </div>
              {p.hasFill && qi === 0
                ? <FillTable lessonId={p.id} introHtml={p.checkIntroHtml} answerHtml={p.fillAnswerHtml} />
                : <OneQuestion lessonId={p.id} lessonTitle={`${p.id} · ${p.title}`} q={p.questions[qi - (p.hasFill ? 1 : 0)]} />}
            </div>
          ) : (
            <Finish lessonId={p.id} next={p.next} questionCount={p.questions.length} />
          )}
          <footer className="fixed bottom-0 inset-x-0 z-20 border-t border-line bg-bg/95 backdrop-blur">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-2 pb-[max(12px,env(safe-area-inset-bottom))]">
              <button onClick={() => (qi > 0 ? go('check', qi - 1, 'a-back') : go('practice', 0, 'a-back'))} className="btn btn-ghost"><span aria-hidden>←</span><span className="hidden sm:inline">{qi > 0 ? 'Back' : 'Practice'}</span></button>
              {qi < pages && <button onClick={() => go('check', qi + 1, 'a-fwd')} className="btn btn-primary ml-auto flex-1 sm:flex-none">{qi === pages - 1 ? 'Finish →' : 'Next →'}</button>}
              {qi >= pages && p.next && <Link href={`/lessons/${p.next.slug}/`} className="btn btn-primary ml-auto flex-1 sm:flex-none">Next lesson: {p.next.label} →</Link>}
            </div>
          </footer>
        </div>
      )}
    </div>
  );
}

function ExplainButton({ lesson, title, text }: { lesson: string; title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const prompt = [
    `I'm a frontend developer learning backend. Explain this idea from the lesson "${lesson}" so it really clicks:`,
    '1. An everyday analogy (a shop, an office, a queue) in 3-4 sentences.',
    '2. A tiny example with 3 rows (names like Ali, Sara, Omar), step by step, as a small table with the time, what each request does, and what the database holds.',
    '3. The mechanism as 3-5 numbered steps at the database/runtime level (which statement runs, which lock or snapshot is involved).',
    '4. One "remember" line I can say in an interview.',
    'Use short sentences and plain words. Then ask me one question to check I understood, and wait for my answer.',
    '', `IDEA: ${title}`, '', text,
  ].join('\n');
  return (
    <div className="mt-8 pt-5 border-t border-line flex flex-wrap items-center gap-3">
      <span className="text-[13px] text-muted">Still fuzzy?</span>
      <button className="btn btn-ghost !min-h-9 h-9 text-[13px]" onClick={() => { navigator.clipboard?.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 2200); }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z" /></svg>
        {copied ? 'Copied: paste it into any AI chat' : 'Copy “explain this simpler” prompt'}
      </button>
    </div>
  );
}

function Outline({ sections, read, current, onPick }: { sections: Section[]; read: Record<string, boolean>; current: number; onPick: (i: number) => void }) {
  return (
    <>
      <p className="eyebrow text-muted px-2 mb-2">Ideas</p>
      <ol className="flex flex-col gap-0.5 text-sm">
        {sections.map((s, i) => {
          const done = read[s.id]; const cur = i === current;
          return (
            <li key={s.id}>
              <button onClick={() => onPick(i)} aria-current={cur ? 'step' : undefined} className={`w-full text-left flex items-center gap-2.5 px-2 py-2 rounded-lg transition-colors ${cur ? 'bg-soft text-ink font-semibold' : 'text-muted hover:text-ink hover:bg-surface'}`}>
                <span className={`w-[18px] h-[18px] shrink-0 rounded-full grid place-items-center text-[10px] transition-all ${done ? 'bg-good text-bg' : cur ? 'border-2 border-accent' : 'border-2 border-line'}`}>{done ? '✓' : ''}</span>
                <span className="leading-snug">{cleanTitle(s.title)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Finish({ lessonId, next, questionCount }: { lessonId: string; next: Props['next']; questionCount: number }) {
  const p = useProgress();
  const l = lessonState(p, lessonId);
  const graded = Object.values(l.answers ?? {}).filter((a) => typeof a.score === 'number');
  const score = graded.reduce((s, a) => s + (a.score ?? 0), 0), max = graded.reduce((s, a) => s + (a.max ?? 0), 0);
  const done = !!l.completed;
  return (
    <div className="a-rise max-w-xl mx-auto text-center py-10">
      <div className="a-pop mx-auto w-20 h-20 rounded-full bg-goodsoft text-good grid place-items-center text-3xl">✓</div>
      <h1 className="mt-5 font-display font-bold text-3xl tracking-tight">{done ? 'Lesson complete' : 'Finish the lesson'}</h1>
      <p className="mt-2 text-muted">
        {graded.length ? `Check questions: ${score}/${max} (${graded.length} of ${questionCount} graded). ` : 'You haven’t graded any answers yet. '}
        {l.practice ? `Practice: ${l.practice.manual ? 'done' : `${l.practice.passed}/${l.practice.total}`}.` : 'Practice not saved yet.'}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button className={`btn ${done ? 'btn-ghost' : 'btn-primary'}`} onClick={() => update((q) => {
          const s = touch(q, lessonId);
          if (s.completed) { delete s.completed; addLog(q, lessonId, 'marked not complete'); }
          else { s.completed = new Date().toISOString(); addLog(q, lessonId, `completed${graded.length ? ` · questions ${score}/${max}` : ''}${s.practice ? ` · practice ${s.practice.passed}/${s.practice.total}` : ''}`); }
        })}>{done ? 'Mark as not complete' : 'Mark lesson complete'}</button>
        {next && <Link href={`/lessons/${next.slug}/`} className="btn btn-ghost">Next: {next.label}</Link>}
      </div>
      <p className="mt-6 text-[13px] text-muted">Nothing is locked. Your answers stay saved; come back and improve them any time.</p>
    </div>
  );
}
