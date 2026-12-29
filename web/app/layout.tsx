import type { Metadata, Viewport } from 'next';
import './globals.css';
import './hljs.css';
import { TabBar, TopBar } from '../components/Chrome';

export const metadata: Metadata = {
  title: 'Beyond the Frontend · backend for frontend developers',
  description: '25 hands-on lessons that take a frontend developer to backend: Postgres, transactions, the ORM underneath, APIs and production concerns. Free, self-paced, with real-database checks.',
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1,
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#0d0f13' }],
};

// Runs before paint so the page never flashes the wrong theme.
const THEME_SCRIPT = `try{var t=localStorage.getItem('btf-theme');var d=t?t==='dark':window.matchMedia('(prefers-color-scheme: dark)').matches;if(d)document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" />
      </head>
      <body className="min-h-screen flex flex-col">
        <TopBar />
        <main className="flex-1 pb-20 md:pb-0">{children}</main>
        <TabBar />
      </body>
    </html>
  );
}
