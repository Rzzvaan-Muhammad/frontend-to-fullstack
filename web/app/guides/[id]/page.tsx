import Link from 'next/link';
import { notFound } from 'next/navigation';
import { allGuides } from '../../../lib/content';

export function generateStaticParams() { return allGuides().map((g) => ({ id: g.id })); }
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = allGuides().find((x) => x.id === id);
  return { title: `${g?.title ?? 'Guide'} · Beyond the Frontend` };
}

export default async function GuidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guides = allGuides();
  const g = guides.find((x) => x.id === id);
  if (!g) notFound();
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10 grid lg:grid-cols-[220px_1fr] gap-8">
      <aside className="lg:sticky lg:top-24 self-start">
        <p className="chip bg-ink text-white">Guides</p>
        <nav className="mt-3 flex lg:flex-col gap-2 overflow-x-auto">
          {guides.map((x) => (
            <Link key={x.id} href={`/guides/${x.id}/`} className={`px-3 py-2 rounded-xl font-bold text-sm whitespace-nowrap ${x.id === id ? 'bg-lime border-2 border-ink' : 'hover:bg-wash'}`}>{x.title}</Link>
          ))}
        </nav>
      </aside>
      <article className="min-w-0">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight">{g.title}</h1>
        <div className="prose mt-6 max-w-3xl" dangerouslySetInnerHTML={{ __html: g.html.replace(/<h2/g, '<h3').replace(/<\/h2>/g, '</h3>') }} />
      </article>
    </div>
  );
}
