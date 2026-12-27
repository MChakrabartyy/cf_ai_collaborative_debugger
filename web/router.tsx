import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes } from 'react';

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
addEventListener('popstate', tell);

export function go(to: string, replace = false): void {
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  tell();
  if (!to.includes('#')) scrollTo(0, 0);
}

export const usePath = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => location.pathname,
  );

export function Link({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(href);
      }}
      {...rest}
    />
  );
}

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title === '' ? 'CollabCode: step through a bug together' : `${title} · CollabCode`;
  }, [title]);
}
