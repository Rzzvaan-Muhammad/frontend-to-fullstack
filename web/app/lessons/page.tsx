import { lessonMetas } from '../../lib/content';
import LessonList from '../../components/LessonList';

export const metadata = { title: 'All lessons · Beyond the Frontend' };
export default function Lessons() {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
      <h1 className="a-rise font-display font-bold text-3xl sm:text-5xl tracking-tight">25 lessons, 5 tiers</h1>
      <p className="a-rise d1 mt-3 text-lg text-muted max-w-2xl">The order is a suggestion. Start anywhere; each lesson stands on its own and says which earlier ones it builds on.</p>
      <LessonList lessons={lessonMetas()} />
    </div>
  );
}
