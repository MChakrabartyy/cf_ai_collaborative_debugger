import { useEffect, useState } from 'react';
import { api, forgetRoom, knownRooms, type KnownRoom } from '../api';
import { Link, useTitle } from '../router';
import { ago, languageName, Page, useMe } from '../ui';

export function Rooms() {
  useTitle('My rooms');
  const me = useMe();
  const [rooms, setRooms] = useState(knownRooms);
  const signedIn = !!me?.user;
  useEffect(() => {
    if (!signedIn) return;
    api<KnownRoom[]>('/me/rooms').then((saved) => {
      const here = knownRooms();
      setRooms([...here, ...saved.filter((s) => !here.some((h) => h.id === s.id))].sort((a, b) => b.openedAt - a.openedAt));
    }, () => {});
  }, [signedIn]);
  const forget = (id: string) => {
    forgetRoom(id);
    if (signedIn) void api(`/me/rooms/${id}`, { method: 'DELETE' }).catch(() => {});
    setRooms((all) => all.filter((r) => r.id !== id));
  };
  return (
    <Page>
      <div className="title-row">
        <h1>My rooms</h1>
        <Link href="/new" className="button">Open a room</Link>
      </div>
      {me && !me.user && (
        <p className="lead">
          These are the rooms this browser has opened.{' '}
          {me.signIn ? <><a href="/api/auth/github">Sign in with GitHub</a> to find them on your other computers too.</> : 'Keep a room\'s link if you want to open it on another computer.'}
        </p>
      )}
      {rooms.length === 0 ? (
        <p className="empty">You have not opened a room yet. <Link href="/practice">A practice bug</Link> is a quick way to try one.</p>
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
