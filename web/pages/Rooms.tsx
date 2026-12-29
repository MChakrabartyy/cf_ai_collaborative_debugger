import { useEffect, useState } from 'react';
import { api, forgetRoom, knownRooms, mergeRooms, saveRooms, type KnownRoom } from '../api';
import { Link, useTitle } from '../router';
import { practiceBySlug } from '../../shared/practice';
import { BugCards } from './Practice';
import { ago, languageName, Page, useMe } from '../ui';

export function Rooms() {
  useTitle('My rooms');
  const me = useMe();
  const [rooms, setRooms] = useState(knownRooms);
  const signedIn = !!me?.user;
  useEffect(() => {
    if (!signedIn) return;
    saveRooms().catch(() => {}).then(() => api<KnownRoom[]>('/me/rooms')).then((saved) => setRooms(mergeRooms(knownRooms(), saved)), () => {});
  }, [signedIn]);
  const forget = (id: string) => {
    forgetRoom(id);
    if (signedIn) void api(`/me/rooms/${id}`, { method: 'DELETE' }).catch(() => {});
    setRooms((all) => all.filter((r) => r.id !== id));
  };
  return (
    <Page title="My rooms" lead={me && !me.user && (
      <>
        These are the rooms this browser has opened.{' '}
        {me.signIn ? <><a href="/api/auth/github">Sign in with GitHub</a> to find them on your other computers too.</> : 'Keep a room\'s link if you want to open it on another computer.'}
      </>
    )}>
      {rooms.length === 0 ? (
        <>
          <h2 className="first">Nothing here yet. Start with one of these.</h2>
          <BugCards bugs={['cart-total', 'missing-user', 'even-numbers'].map((slug) => practiceBySlug(slug)!)} />
          <p>Or <Link href="/new">paste your own code</Link>.</p>
        </>
      ) : (
        <ul className="room-list">
          {rooms.map((r) => (
            <li key={r.id}>
              <Link href={`/r/${r.id}#k=${r.key}`}>{r.title}</Link>
              <span>{languageName[r.language]}</span>
              <span>{r.role === 'owner' ? 'You made it' : r.role === 'edit' ? 'You can edit' : 'Watch only'}</span>
              <span>{ago(r.openedAt)}</span>
              <button type="button" className="quiet" onClick={() => forget(r.id)} aria-label={`Take ${r.title} off this list`}>Take off list</button>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
