// Reads ../content at build time and turns the markdown into data for the pages.
import fs from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSlug from 'rehype-slug';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';

const ROOT = path.join(process.cwd(), '..', 'content');

export type GuideItem = { pts: number; text: string };
export type Question = { n: number; html: string; plain: string; answerHtml: string; answerPlain: string; guide: GuideItem[]; max: number };
export type Section = { id: string; title: string; html: string; caption: string; remember: string; rich: boolean; textLength: number; text: string; visualAt?: [string, string] };
export type Lesson = {
  id: string; num: number; slug: string; title: string; tier: number; tierName: string; minutes: number;
  practicePath: string; check: string; remember: string;
  sections: Section[];
  practice: { html: string; explain: [string, string][] };
  checkIntroHtml: string; fillAnswerHtml: string; hasFill: boolean;
  questions: Question[];
};
export type LessonMeta = Omit<Lesson, 'sections' | 'practice' | 'checkIntroHtml' | 'fillAnswerHtml' | 'questions'> & { questionCount: number; maxPoints: number; sectionIds: string[] };
export type Guide = { id: string; title: string; order: number; html: string };

export function mdToHtml(md: string): string {
  return String(
    unified().use(remarkParse).use(remarkGfm).use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeRaw).use(rehypeSlug).use(rehypeHighlight, { detect: false, ignoreMissing: true } as any).use(rehypeStringify)
      .processSync(md),
  );
}

const plain = (md: string) => md.replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*/g, '')).replace(/[*`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
const slugify = (s: string) => s.toLowerCase().replace(/[`*]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

function splitH2(md: string) {
  const parts: { title: string; body: string }[] = [];
  const re = /^## (.+)$/gm;
  let m: RegExpExecArray | null; let last = 0; let title = '';
  while ((m = re.exec(md))) {
    if (m.index > last || title) parts.push({ title, body: md.slice(last, m.index) });
    title = m[1].trim(); last = re.lastIndex;
  }
  parts.push({ title, body: md.slice(last) });
  return parts.filter((p) => p.title || p.body.trim());
}

/** 2-column tables that explain checker messages: "When the check says | It means" and similar */
function explainTable(md: string): [string, string][] {
  const out: [string, string][] = [];
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i];
    if (!/^\|/.test(h) || !/When the (check|race) says|^\|\s*Message|^\|\s*If the check says/i.test(h)) continue;
    for (let j = i + 2; j < lines.length && /^\|/.test(lines[j]); j++) {
      const cells = lines[j].split('|').slice(1, -1).map((c) => c.trim());
      if (cells.length >= 2) out.push([cells[0].replace(/`/g, ''), cells.slice(1).join(' ').replace(/`/g, '')]);
    }
  }
  return out;
}

function parseAnswers(md: string) {
  const fill = md.match(/## Fill-in table\n([\s\S]*?)(?=\n## Q\d|$)/);
  const qs: { answerMd: string; guide: GuideItem[] }[] = [];
  const re = /^## Q(\d)[^\n]*\n([\s\S]*?)(?=^## Q\d|(?![\s\S]))/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    const [ans, g = ''] = m[2].split('**Marking guide**');
    const guide = [...g.matchAll(/^- (\d+(?:\.\d+)?) pts?: (.+)$/gm)].map((x) => ({ pts: Number(x[1]), text: x[2].trim() }));
    qs[Number(m[1]) - 1] = { answerMd: ans.trim(), guide };
  }
  return { fillMd: fill ? fill[1].trim() : '', qs };
}

function readLesson(file: string): Lesson {
  const raw = fs.readFileSync(path.join(ROOT, 'lessons', file), 'utf8');
  const { data, content } = matter(raw);
  const slug = file.replace(/\.md$/, '');
  const ansPath = path.join(ROOT, 'answers', file);
  const answers = parseAnswers(fs.existsSync(ansPath) ? matter(fs.readFileSync(ansPath, 'utf8')).content : '');
  const sections: Section[] = [];
  let practice = { html: '', explain: [] as [string, string][] };
  let checkIntroHtml = '';
  let hasFill = false;
  const questions: Question[] = [];
  for (const p of splitH2(content)) {
    const t = p.title.replace(/^\d+\.\s*/, '');
    if (/^Practice/i.test(t)) {
      practice = { html: mdToHtml(p.body), explain: explainTable(p.body) };
    } else if (/^Check questions/i.test(t)) {
      const body = p.body.replace(/^Answers and marking guide:.*$/m, '').trim();
      const idx = body.search(/^\*\*Q1\.\*\*/m);
      const intro = idx >= 0 ? body.slice(0, idx) : '';
      hasFill = /___/.test(intro);
      checkIntroHtml = mdToHtml(intro.replace(/___/g, '<input class="blank" aria-label="your answer" />'));
      const qre = /^\*\*Q(\d)\.\*\*\s*([\s\S]*?)(?=^\*\*Q\d\.\*\*|(?![\s\S]))/gm;
      let m: RegExpExecArray | null;
      while ((m = qre.exec(body))) {
        const n = Number(m[1]);
        const a = answers.qs[n - 1] ?? { answerMd: '', guide: [] };
        questions.push({ n, html: mdToHtml(m[2].trim()), plain: plain(m[2]), answerHtml: mdToHtml(a.answerMd), answerPlain: plain(a.answerMd), guide: a.guide, max: a.guide.reduce((s, g) => s + g.pts, 0) || 5 });
      }
    } else {
      const title = p.title || 'Introduction';
      const raw = p.body.trim();
      const hasMarker = /^:::(timeline|visual)\s*$/m.test(raw);
      const body = raw.replace(/^:::(timeline|visual)\s*$/m, '').trim();
      const paras = body.split(/\n\s*\n/).map((x) => x.trim()).filter((x) => x && !/^(```|\||>|-|\d+\.|#|<)/.test(x));
      const firstPara = plain(paras[0] ?? '').replace(/\s+/g, ' ');
      const sentence = (firstPara.match(/^.{20,220}?[.!?](\s|$)/)?.[0] ?? firstPara.slice(0, 200)).trim();
      const quote = body.match(/^>\s*\*\*Remember in one line:\*\*\s*(.+)$/m)?.[1] ?? '';
      sections.push({
        id: slugify(title) || `s${sections.length}`, title, html: mdToHtml(body),
        caption: sentence, remember: plain(quote), rich: /```|^\|/m.test(body), textLength: plain(body).length, text: body.slice(0, 5000),
        ...(hasMarker ? { visualAt: raw.split(/^:::(?:timeline|visual)\s*$/m).map((x) => mdToHtml(x.trim())).slice(0, 2) as [string, string] } : {}),
      });
    }
  }
  return {
    id: String(data.id), num: Number(String(data.id).slice(1)), slug, title: data.title, tier: Number(data.tier), tierName: data.tierName,
    minutes: Number(data.minutes), practicePath: data.practice, check: data.check, remember: data.remember,
    sections, practice, checkIntroHtml, fillAnswerHtml: answers.fillMd ? mdToHtml(answers.fillMd) : '', hasFill, questions,
  };
}

let cache: Lesson[] | null = null;
export function allLessons(): Lesson[] {
  if (!cache) cache = fs.readdirSync(path.join(ROOT, 'lessons')).filter((f) => f.endsWith('.md')).map(readLesson).sort((a, b) => a.num - b.num);
  return cache;
}
export const lessonBySlug = (slug: string) => allLessons().find((l) => l.slug === slug);

export function lessonMetas(): LessonMeta[] {
  return allLessons().map(({ sections, practice, checkIntroHtml, fillAnswerHtml, questions, ...m }) => ({
    ...m, questionCount: questions.length, maxPoints: questions.reduce((s, q) => s + q.max, 0), sectionIds: sections.map((s) => s.id),
  }));
}

export function allGuides(): Guide[] {
  const dir = path.join(ROOT, 'guides');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const { data, content } = matter(fs.readFileSync(path.join(dir, f), 'utf8'));
    return { id: data.id, title: data.title, order: Number(data.order), html: mdToHtml(content) };
  }).sort((a, b) => a.order - b.order);
}

export const TIERS: Record<number, { name: string; color: string; ink: string }> = {
  1: { name: 'Database fundamentals', color: '#2F5BFF', ink: '#ffffff' },
  2: { name: 'Transactions and concurrency', color: '#E8590C', ink: '#ffffff' },
  3: { name: 'How the ORM behaves underneath', color: '#0E9F6E', ink: '#ffffff' },
  4: { name: 'Runtime and API design', color: '#7C3AED', ink: '#ffffff' },
  5: { name: 'Production concerns', color: '#64748B', ink: '#ffffff' },
};
