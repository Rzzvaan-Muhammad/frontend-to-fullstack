'use client';
// Site chrome: top bar, theme switch, phone tab bar.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const NAV = [
  { href: '/', label: 'Home', icon: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z' },
  { href: '/lessons/', label: 'Lessons', icon: 'M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM8 7h8' },
  { href: '/guides/getting-started/', label: 'Guides', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v4l3 2' },
  { href: '/progress/', label: 'Progress', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
];
const active = (path: string, href: string) => (href === '/' ? path === '/' : path.startsWith(href.replace(/getting-started\/$/, '')));

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      let saved: string | null = null;
      try { saved = localStorage.getItem('btf-theme'); } catch {}
      if (!saved) { document.documentElement.classList.toggle('dark', mq.matches); setDark(mq.matches); }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('btf-theme', next ? 'dark' : 'light'); } catch {}
    setDark(next);
  };
  return (
    <button onClick={toggle} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} className="btn btn-ghost !px-0 w-10 !min-h-10 h-10">
      {dark ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
      )}
    </button>
  );
}

export function Logo({ withName = true }: { withName?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5 shrink-0" aria-label="Beyond the Frontend, home">
      <span className="grid place-items-center w-8 h-8 rounded-lg bg-ink text-bg font-display font-bold text-[12px]">BtF</span>
      {withName && <span className="font-display font-bold text-[16px] tracking-tight">Beyond the Frontend</span>}
    </Link>
  );
}

export function TopBar() {
  const path = usePathname() || '/';
  if (/^\/lessons\/L\d/.test(path)) return null; // lesson pages have their own bar
  return (
    <header className="sticky top-0 z-30 bg-bg/90 backdrop-blur border-b border-line">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center gap-4">
        <Logo />
        <nav className="ml-auto hidden md:flex items-center gap-1 text-sm font-semibold">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`px-3 py-2 rounded-lg transition-colors ${active(path, n.href) ? 'bg-surface text-ink' : 'text-muted hover:text-ink'}`}>{n.label}</Link>
          ))}
        </nav>
        <div className="ml-auto md:ml-2"><ThemeToggle /></div>
      </div>
    </header>
  );
}

export function TabBar() {
  const path = usePathname() || '/';
  if (/^\/lessons\/L\d/.test(path)) return null;
  return (
    <nav aria-label="Main" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-bg/95 backdrop-blur border-t border-line grid grid-cols-4 px-2 pt-2 pb-[max(10px,env(safe-area-inset-bottom))]">
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} className={`flex flex-col items-center gap-1 py-1.5 text-[11px] font-semibold ${active(path, n.href) ? 'text-accent' : 'text-muted'}`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d={n.icon} /></svg>
          {n.label}
        </Link>
      ))}
    </nav>
  );
}
