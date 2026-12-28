import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, createRoom, type Me } from './api';
import { go, Link } from './router';

export const REPO = 'https://github.com/MChakrabartyy/cf_ai_collaborative_debugger';

export function Page({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <>
      <Header />
      <main id="main" className={narrow ? 'page narrow' : 'page'}>{children}</main>
      <Footer />
    </>
  );
}

export function Header() {
  const me = useMe();
  return (
    <header className="site-header">
      <a className="skip" href="#main">Skip to content</a>
      <Link href="/" className="brand">CollabCode</Link>
      <nav aria-label="Main">
        <Link href="/practice">Practice bugs</Link>
        <Link href="/docs">API and MCP</Link>
        <Link href="/rooms">{me?.user ? `${me.user.name ?? me.user.login}'s rooms` : 'My rooms'}</Link>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <span>CollabCode is made by Brishti.</span>
      <nav aria-label="More">
        <Link href="/limits">What it does not do</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/status">Status</Link>
        <Link href="/account">Account</Link>
        <a href={REPO}>Source code</a>
      </nav>
    </footer>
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
export function OpenRoom({ room, className = 'button', children }: { room: Parameters<typeof createRoom>[0]; className?: string; children: ReactNode }) {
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
        {state === 'busy' ? 'Opening…' : children}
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
