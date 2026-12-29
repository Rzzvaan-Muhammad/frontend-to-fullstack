'use client';
// Progress lives in this browser only (localStorage). Export/import moves it between devices.
import { useSyncExternalStore } from 'react';

export type AnswerState = { text?: string; checked?: number[]; score?: number; max?: number; revealed?: boolean; at?: string };
export type PracticeState = { passed: number; total: number; at: string; raw?: string; manual?: boolean };
export type LessonState = {
  read?: Record<string, boolean>;
  practice?: PracticeState;
  answers?: Record<string, AnswerState>;
  blanks?: string[];
  started?: string;
  completed?: string;
};
export type LogEntry = { at: string; lesson?: string; text: string };
export type Progress = {
  version: 1;
  owner?: string;
  lessons: Record<string, LessonState>;
  log: LogEntry[];
  plan: { hoursPerDay: number; daysPerWeek: number; target?: string };
};

const KEY = 'beyond-the-frontend:progress:v1';
const empty = (): Progress => ({ version: 1, lessons: {}, log: [], plan: { hoursPerDay: 2, daysPerWeek: 5 } });

let state: Progress = empty();
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) state = { ...empty(), ...JSON.parse(raw) };
  } catch { /* private mode or broken JSON: start empty */ }
}
function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
  listeners.forEach((l) => l());
}

export function useProgress(): Progress {
  return useSyncExternalStore(
    (cb) => { load(); listeners.add(cb); return () => listeners.delete(cb); },
    () => { load(); return state; },
    () => SERVER,
  );
}
const SERVER = empty();

export function update(fn: (p: Progress) => void) {
  load();
  const next: Progress = structuredClone(state);
  fn(next);
  state = next;
  save();
}

export function lessonState(p: Progress, id: string): LessonState { return p.lessons[id] ?? {}; }
export function touch(p: Progress, id: string): LessonState {
  const l = (p.lessons[id] ??= {});
  l.started ??= new Date().toISOString();
  return l;
}
export function addLog(p: Progress, lesson: string | undefined, text: string) {
  p.log.unshift({ at: new Date().toISOString(), lesson, text });
  p.log = p.log.slice(0, 500);
}

/** what the dashboard needs per lesson */
export function summarize(p: Progress, meta: { id: string; sectionIds: string[]; questionCount: number; maxPoints: number }) {
  const l = lessonState(p, meta.id);
  const read = meta.sectionIds.filter((s) => l.read?.[s]).length;
  const graded = Object.values(l.answers ?? {}).filter((a) => typeof a.score === 'number');
  const score = graded.reduce((s, a) => s + (a.score ?? 0), 0);
  const practiceDone = !!l.practice && l.practice.passed >= l.practice.total && l.practice.total > 0;
  const questionsDone = graded.length >= meta.questionCount && meta.questionCount > 0;
  const done = !!l.completed || (practiceDone && questionsDone);
  const started = !!l.started || read > 0 || !!l.practice || graded.length > 0;
  const pct = done ? 1 : (read / Math.max(1, meta.sectionIds.length)) * 0.4 + (practiceDone ? 0.3 : 0) + (graded.length / Math.max(1, meta.questionCount)) * 0.3;
  return { read, graded: graded.length, score, practiceDone, questionsDone, done, started, pct, status: done ? 'done' : started ? 'progress' : 'todo' as 'done' | 'progress' | 'todo' };
}

export function exportJson(p: Progress) {
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `beyond-the-frontend-progress-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** merge an imported file: per lesson, keep whichever side has more; logs are combined */
export function importJson(text: string): string {
  const incoming = JSON.parse(text) as Progress;
  if (!incoming || typeof incoming !== 'object' || !incoming.lessons) throw new Error('This is not a progress file.');
  update((p) => {
    for (const [id, l] of Object.entries(incoming.lessons)) {
      const cur = p.lessons[id] ?? {};
      p.lessons[id] = {
        ...cur, ...l,
        read: { ...(cur.read ?? {}), ...(l.read ?? {}) },
        answers: { ...(cur.answers ?? {}), ...(l.answers ?? {}) },
        practice: (l.practice && (!cur.practice || l.practice.passed >= cur.practice.passed)) ? l.practice : cur.practice,
      };
    }
    const seen = new Set(p.log.map((e) => e.at + e.text));
    p.log = [...p.log, ...(incoming.log ?? []).filter((e) => !seen.has(e.at + e.text))].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 500);
    if (incoming.owner) p.owner = incoming.owner;
    if (incoming.plan) p.plan = { ...p.plan, ...incoming.plan };
  });
  return `Imported ${Object.keys(incoming.lessons).length} lessons.`;
}

export function resetAll() { update((p) => { Object.assign(p, empty()); }); }

/** parse pasted checker output: ✅/❌/⬜/🐞 lines and "N/M steps passing" */
export function parseCheck(raw: string) {
  const lines = raw.split('\n');
  const steps: { icon: string; status: 'PASS' | 'FAIL' | 'TODO' | 'DEMO'; title: string; notes: string[] }[] = [];
  for (const line of lines) {
    const m = line.match(/^\s*(✅|❌|⬜|🐞)\s*(PASS|FAIL|TODO|DEMO)?\s*(.*)$/u);
    if (m) { steps.push({ icon: m[1], status: (m[2] as any) ?? ({ '✅': 'PASS', '❌': 'FAIL', '⬜': 'TODO', '🐞': 'DEMO' } as any)[m[1]], title: m[3].trim(), notes: [] }); continue; }
    if (steps.length && line.trim()) steps[steps.length - 1].notes.push(line.trim());
  }
  const sum = raw.match(/(\d+)\s*\/\s*(\d+)\s+(?:steps?|fixes?)\s+passing/i);
  const failedLines = lines.filter((l) => /✗|❌|FAIL/.test(l)).map((l) => l.trim());
  return { steps, passed: sum ? Number(sum[1]) : steps.filter((s) => s.status === 'PASS').length, total: sum ? Number(sum[2]) : steps.filter((s) => s.status !== 'DEMO').length, hasSummary: !!sum, failedLines };
}

/** find explanations from the lesson's "When the check says" table for failing lines */
export function explainFailures(failedLines: string[], table: [string, string][]) {
  const norm = (s: string) => s.toLowerCase().replace(/[`"'“”]/g, '').replace(/\s+/g, ' ');
  const hits: { line: string; pattern: string; meaning: string }[] = [];
  for (const line of failedLines) {
    const L = norm(line);
    for (const [pattern, meaning] of table) {
      const frags = norm(pattern).split(/…|\.\.\.|\/| or /).map((f) => f.replace(/\(.*?\)/g, '').trim()).filter((f) => f.length >= 4);
      if (frags.some((f) => L.includes(f))) { hits.push({ line, pattern, meaning }); break; }
    }
  }
  return hits;
}
