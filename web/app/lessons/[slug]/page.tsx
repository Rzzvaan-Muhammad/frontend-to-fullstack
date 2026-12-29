import Link from 'next/link';
import { notFound } from 'next/navigation';
import { allLessons, lessonBySlug, TIERS } from '../../../lib/content';
import { MarkRead, LessonToc, LessonStatusBar, CompleteLesson } from '../../../components/LessonBits';
import Checker from '../../../components/Checker';
import Questions from '../../../components/Questions';
import FillTable from '../../../components/FillTable';

export function generateStaticParams() { return allLessons().map((l) => ({ slug: l.slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const l = lessonBySlug(slug);
  return { title: l ? `${l.id} · ${l.title} · Beyond the Frontend` : 'Lesson', description: l?.remember };
}

export default async function LessonPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lesson = lessonBySlug(slug);
  if (!lesson) notFound();
  const all = allLessons();
  const i = all.findIndex((l) => l.slug === slug);
  const prev = all[i - 1], next = all[i + 1];
  const tier = TIERS[lesson.tier];
  const toc = [
    ...lesson.sections.map((s) => ({ id: s.id, title: s.title })),
    { id: 'practice', title: 'Practice' },
    { id: 'check', title: 'Check questions' },
  ];
  return (
    <div>
      <div style={{ background: tier.color, color: tier.ink }} className="border-b-2 border-ink">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 sm:py-14">
          <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold uppercase tracking-wider opacity-90">
            <Link href="/lessons/" className="underline underline-offset-4">Lessons</Link>
            <span>/</span><span>Tier {lesson.tier} · {lesson.tierName}</span>
          </div>
          <h1 className="mt-4 text-5xl sm:text-7xl font-black tracking-tight leading-[0.95]">
            <span className="block text-2xl sm:text-3xl opacity-80 mb-2">{lesson.id}</span>{lesson.title}
          </h1>
          <div className="mt-6 flex flex-wrap gap-2 text-sm font-bold">
            <span className="chip bg-white text-ink">~{Math.round(lesson.minutes / 60 * 10) / 10} h</span>
            <span className="chip bg-white text-ink">{lesson.sections.length} sections</span>
            <span className="chip bg-white text-ink">{lesson.questions.length} check questions</span>
            <code className="chip bg-ink text-lime normal-case tracking-normal">{lesson.check}</code>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[250px_minmax(0,1fr)] gap-10">
        <aside className="lg:sticky lg:top-20 self-start">
          <LessonToc lessonId={lesson.id} items={toc} />
        </aside>
        <article className="min-w-0 max-w-3xl">
          <div className="card shadow-hard p-5 sm:p-6 bg-lime">
            <p className="chip bg-ink text-lime">Remember in one line</p>
            <p className="mt-3 text-lg sm:text-xl font-bold leading-snug">{lesson.remember}</p>
          </div>
          <LessonStatusBar lessonId={lesson.id} sectionIds={lesson.sections.map((s) => s.id)} questionCount={lesson.questions.length} />

          {lesson.sections.map((s, n) => (
            <section key={s.id} id={s.id} className="scroll-mt-24 pt-10">
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight flex items-baseline gap-3">
                <span className="text-sm font-extrabold text-muted tabular-nums">{String(n + 1).padStart(2, '0')}</span>{s.title.replace(/^\d+\.\s*/, '')}
              </h2>
              <div className="prose mt-3" dangerouslySetInnerHTML={{ __html: s.html }} />
              <MarkRead lessonId={lesson.id} sectionId={s.id} />
            </section>
          ))}

          <section id="practice" className="scroll-mt-24 pt-14">
            <div className="card p-5 sm:p-8 border-ink">
              <p className="chip text-white" style={{ background: tier.color }}>Practice</p>
              <h2 className="mt-3 text-3xl sm:text-4xl font-black tracking-tight">Build it, break it, fix it</h2>
              <p className="mt-2 text-muted">Code lives in <code className="font-mono text-ink">{lesson.practicePath}</code>. Run <code className="font-mono text-ink">{lesson.check}</code> after every change.</p>
              <div className="prose mt-4" dangerouslySetInnerHTML={{ __html: lesson.practice.html.replace(/<h2/g, '<h3').replace(/<\/h2>/g, '</h3>') }} />
              <Checker lessonId={lesson.id} command={lesson.check} explain={lesson.practice.explain} />
            </div>
          </section>

          <section id="check" className="scroll-mt-24 pt-14">
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">Check questions</h2>
            <p className="mt-2 text-muted">Answer in your own words first. Then reveal the model answer and tick only the points your answer really explains. Use the sentence pattern: <em>First ___ happens, so ___. Then ___, which ___. That's why ___.</em></p>
            {lesson.hasFill && <FillTable lessonId={lesson.id} introHtml={lesson.checkIntroHtml} answerHtml={lesson.fillAnswerHtml} />}
            <Questions lessonId={lesson.id} lessonTitle={`${lesson.id} · ${lesson.title}`} questions={lesson.questions} />
            <CompleteLesson lessonId={lesson.id} sectionIds={lesson.sections.map((s) => s.id)} questionCount={lesson.questions.length} />
          </section>

          <nav className="mt-14 grid sm:grid-cols-2 gap-4">
            {prev ? <Link href={`/lessons/${prev.slug}/`} className="card p-5 hover:bg-wash"><span className="text-sm font-bold text-muted">← Previous</span><span className="block text-lg font-black">{prev.id} · {prev.title}</span></Link> : <span />}
            {next ? <Link href={`/lessons/${next.slug}/`} className="card p-5 hover:bg-wash sm:text-right"><span className="text-sm font-bold text-muted">Next →</span><span className="block text-lg font-black">{next.id} · {next.title}</span></Link> : <span />}
          </nav>
        </article>
      </div>
    </div>
  );
}
