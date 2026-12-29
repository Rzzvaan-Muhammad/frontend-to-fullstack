import { notFound } from 'next/navigation';
import { allLessons, lessonBySlug, TIERS } from '../../../lib/content';
import { VISUALS } from '../../../lib/visuals';
import LessonPlayer from '../../../components/LessonPlayer';

export function generateStaticParams() { return allLessons().map((l) => ({ slug: l.slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const l = lessonBySlug(slug);
  return { title: l ? `${l.id} · ${l.title} · Beyond the Frontend` : 'Lesson', description: l?.remember };
}

export default async function LessonPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const l = lessonBySlug(slug);
  if (!l) notFound();
  const all = allLessons();
  const i = all.findIndex((x) => x.slug === slug);
  const prev = all[i - 1], next = all[i + 1];
  return (
    <LessonPlayer
      id={l.id} title={l.title} tier={l.tier} tierName={l.tierName} tierColor={TIERS[l.tier].color} minutes={l.minutes}
      practicePath={l.practicePath} check={l.check} remember={l.remember}
      sections={l.sections} practiceHtml={l.practice.html} explain={l.practice.explain}
      checkIntroHtml={l.checkIntroHtml} fillAnswerHtml={l.fillAnswerHtml} hasFill={l.hasFill} questions={l.questions}
      visual={VISUALS[l.id] ?? null}
      prev={prev ? { slug: prev.slug, label: `${prev.id} · ${prev.title}` } : null}
      next={next ? { slug: next.slug, label: `${next.id} · ${next.title}` } : null}
    />
  );
}
