import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, createRoom, type Me } from './api';
import { go, Link } from './router';

export const REPO = 'https://github.com/MChakrabartyy/cf_ai_collaborative_debugger';

/** Three steps of a recording, the middle one gone wrong. */
export const Mark = () => (
  <svg className="mark" viewBox="0 0 28 24" aria-hidden="true">
    <rect x="0" y="4" width="8" height="16" rx="1.5" fill="currentColor" opacity="0.4" />
    <rect x="10" y="0" width="8" height="24" rx="1.5" fill="var(--wrong)" />
    <rect x="20" y="4" width="8" height="16" rx="1.5" fill="currentColor" />
  </svg>
);
/** The grid squares that are lit in a hero: column, row, strength. */
const SQUARES = [[5, 4, 0.05], [3, 6, 0.05], [6, 9, 0.05], [2, 11, 0.05], [8, 11, 0.06], [19, 2, 0.08], [28, 4, 0.14], [30, 6, 0.14], [26, 8, 0.14], [21, 11, 0.14], [16, 13, 0.1]] as const;

/** The panel at the top of every page, with the menu in it. */
export function Hero({ children, small }: { children: ReactNode; small?: boolean }) {
  return (
    <div className={small ? 'hero small' : 'hero'}>
      <svg className="hero-grid" aria-hidden="true">
        <defs><pattern id="g" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0V36" fill="none" stroke="#fff" strokeOpacity=".055" /></pattern></defs>
        <rect width="100%" height="100%" fill="url(#g)" />
        {SQUARES.map(([x, y, o]) => <rect key={`${x} ${y}`} x={x * 36} y={y * 36} width="36" height="36" fill="#fff" fillOpacity={o} />)}
      </svg>
      <Header />
      <div className="hero-text">{children}</div>
    </div>
  );
}

function Header() {
  const [menu, setMenu] = useState(false);
  const links = (
    <>
      <Link href="/#features">Features</Link>
      <Link href="/practice">Practice bugs</Link>
      <Link href="/docs">API and MCP</Link>
      <Link href="/rooms">My rooms</Link>
      <Link href="/#questions">Questions</Link>
    </>
  );
  return (
    <header className="top">
      <a className="skip" href="#content">Skip to content</a>
      <Link href="/" className="name"><Mark />CollabCode</Link>
      <nav aria-label="Main">{links}</nav>
      <Link href="/new" className="button small">Open a room</Link>
      <button type="button" className="burger" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu(!menu)}><i /><i /><i /></button>
      {menu && <nav className="sheet" aria-label="Menu" onClick={() => setMenu(false)}>{links}<Link href="/new" className="button">Open a room</Link></nav>}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div><strong>CollabCode</strong><p>Step through a bug together.</p><small>Made by Brishti</small></div>
      <nav aria-label="Product"><h3>Product</h3><Link href="/new">Open a room</Link><Link href="/practice">Practice bugs</Link><Link href="/rooms">My rooms</Link></nav>
      <nav aria-label="Build"><h3>Build</h3><Link href="/docs">API and MCP</Link><a href={REPO}>Source code</a><Link href="/status">Status</Link></nav>
      <nav aria-label="Fine print"><h3>Fine print</h3><Link href="/limits">What it does not do</Link><Link href="/privacy">Privacy</Link><Link href="/account">Account</Link></nav>
    </footer>
  );
}

export function Page({ title, lead, children, narrow }: { title: string; lead?: ReactNode; children: ReactNode; narrow?: boolean }) {
  return (
    <div className="site">
      <Hero small><h1>{title}</h1>{lead && <p>{lead}</p>}</Hero>
      <main id="content" className={narrow ? 'page narrow' : 'page'}>{children}</main>
      <Footer />
    </div>
  );
}

let mePromise: Promise<Me> | null = null;
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let live = true;
    mePromise ??= api<Me>('/me').catch(() => ({ user: null, signIn: false }));
    void mePromise.then((m) => live && setMe(m));
    return () => void (live = false);
  }, []);
  return me;
}

/** Makes a room and goes to it. Says what went wrong if it could not. */
export function OpenRoom({ room, className = 'button', busy = 'Opening…', children }: { room: Parameters<typeof createRoom>[0]; className?: string; busy?: ReactNode; children: ReactNode }) {
  const [state, setState] = useState<'idle' | 'busy' | string>('idle');
  return (
    <span className="with-error">
      <button
        type="button"
        className={className}
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          createRoom(room).then(go, (e: Error) => setState(e.message));
        }}
      >
        {state === 'busy' ? busy : children}
      </button>
      {state !== 'idle' && state !== 'busy' && <span role="alert" className="error">{state}</span>}
    </span>
  );
}

export function CopyField({ label, value, help }: { label: string; value: string; help?: string }) {
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <label className="copy-field">
      <span>{label}</span>
      {help && <small>{help}</small>}
      <span className="row">
        <input ref={input} readOnly value={value} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="button plain"
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => input.current?.select());
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </span>
    </label>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="quiet" onClick={() => ref.current?.close()}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ago(time: number): string {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const languageName = { javascript: 'JavaScript', python: 'Python' } as const;
