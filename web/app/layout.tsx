import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import './globals.css';
import './hljs.css';

export const metadata: Metadata = {
  title: 'Beyond the Frontend · backend for frontend developers',
  description: '25 hands-on lessons that take a frontend developer to backend: Postgres, transactions, the ORM underneath, APIs and production concerns. Free, self-paced, with real-database checks.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#111111' };

const NAV = [
  { href: '/', label: 'Dashboard' },
  { href: '/lessons/', label: 'Lessons' },
  { href: '/guides/getting-started/', label: 'Guides' },
  { href: '/progress/', label: 'Progress' },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b-2 border-ink">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center gap-4">
            <Link href="/" className="flex items-center gap-2 font-black tracking-tight text-lg shrink-0">
              <span className="inline-grid place-items-center w-9 h-9 rounded-xl bg-ink text-lime text-sm">BtF</span>
              <span className="hidden sm:inline">Beyond the Frontend</span>
            </Link>
            <nav className="ml-auto flex items-center gap-0 sm:gap-1 overflow-x-auto">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="px-2 sm:px-3 py-2 rounded-full text-[13px] sm:text-sm font-bold hover:bg-wash whitespace-nowrap">{n.label}</Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t-2 border-ink mt-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 text-sm text-muted flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
            <p><strong className="text-ink">Beyond the Frontend</strong> by Muhammad Rizwan. Lessons CC BY-NC 4.0, code MIT.</p>
            <p>Your progress is saved in this browser only. <Link className="underline font-semibold" href="/progress/">Export it</Link> to move devices.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
