import { useCallback, useEffect, useRef, useState } from 'react';
import type { Change, LiveEvent, Note, RoomView, RunSummary } from '../../shared/api';
import type { Run } from '../../shared/trace';
import { api, forgetRoom, rememberRoom } from '../api';
import { LiveRoom } from '../live';

export interface Person {
  client: number;
  name: string;
  color: string;
  runId: string | null;
  step: number;
}

export const COLOURS = ['#1f4fd8', '#b3261e', '#0b7a4b', '#7a1fa2', '#a04a00', '#00677d', '#9c1458', '#4a5a00'];

const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

/** One room, kept up to date by its live connection. */
export function useRoom(id: string, key: string, name: string, signedIn: boolean) {
  const [view, setView] = useState<RoomView | null>(null);
  const [error, setError] = useState('');
  const [gone, setGone] = useState<'deleted' | 'link-reset' | null>(null);
  const [live, setLive] = useState<LiveRoom | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [, redraw] = useState(0);
  const runs = useRef(new Map<string, Run>());

  const call = useCallback(<T,>(path: string, options: Parameters<typeof api>[1] = {}) => api<T>(`/rooms/${id}${path}`, { key, ...options }), [id, key]);

  // Load once, then again after every reconnect, since events may have been missed.
  const load = useCallback(
    () => call<RoomView>('').then((v) => {
      setView(v);
      const entry = { id, key, role: v.role, title: v.title, language: v.language };
      rememberRoom({ ...entry, openedAt: Date.now() });
      if (signedIn) void api(`/me/rooms/${id}`, { method: 'PUT', body: { key, role: v.role, title: v.title, language: v.language } }).catch(() => {});
    }),
    [call, id, key, signedIn],
  );
  useEffect(() => {
    if (!key) return setError('This link is missing its key. Ask for the whole link, including the part after #.');
    load().catch((e: Error) => setError(e.message));
  }, [load, key]);

  const ready = view !== null;
  useEffect(() => {
    if (!ready || !name) return;
    const patch = (change: (v: RoomView) => Partial<RoomView>) => setView((v) => v && { ...v, ...change(v) });
    const onEvent = (event: LiveEvent) => {
      switch (event.type) {
        case 'room': return patch(() => ({ title: event.title, language: event.language }));
        case 'run': return patch((v) => ({ runs: upsert(v.runs, event.run).slice(-20) }));
        case 'note': return patch((v) => ({ notes: upsert(v.notes, event.note) }));
        case 'note-removed': return patch((v) => ({ notes: v.notes.filter((n) => n.id !== event.id) }));
        case 'change': return patch((v) => ({ changes: upsert(v.changes, event.change) }));
        case 'gone':
          if (event.reason === 'deleted') forgetRoom(id);
          return setGone(event.reason);
      }
    };
    const room = new LiveRoom(`${location.origin.replace(/^http/, 'ws')}/api/rooms/${id}/live`, key, onEvent);
    const color = COLOURS[room.doc.clientID % COLOURS.length]!;
    room.who.setLocalState({ user: { name, color, colorLight: `${color}33` }, runId: null, step: 0 });
    let wasOnline = false;
    const unsubscribe = room.subscribe(() => {
      if (room.status === 'online' && !wasOnline) void load().catch(() => {});
      wasOnline = room.status === 'online';
      redraw((n) => n + 1);
    });
    const listPeople = () =>
      setPeople(
        [...room.who.getStates()]
          .filter(([, s]) => s.user)
          .map(([client, s]) => ({ client, name: String(s.user.name).slice(0, 40), color: COLOURS.includes(s.user.color) ? s.user.color : COLOURS[0]!, runId: s.runId ?? null, step: Number(s.step) || 0 }))
          .sort((a, b) => a.client - b.client),
      );
    // Two people can start with the same colour. Whoever has the higher number moves.
    const pickColour = () => {
      const mine = room.who.getLocalState();
      const others = [...room.who.getStates()].filter(([c]) => c !== room.doc.clientID);
      if (!mine || !others.some(([c, s]) => c < room.doc.clientID && s.user?.color === mine.user.color)) return;
      const free = COLOURS.find((colour) => !others.some(([, s]) => s.user?.color === colour));
      if (free) room.who.setLocalStateField('user', { ...mine.user, color: free, colorLight: `${free}33` });
    };
    room.who.on('change', pickColour);
    room.who.on('change', listPeople);
    listPeople();
    setLive(room);
    return () => {
      unsubscribe();
      room.close();
      setLive(null);
    };
  }, [ready, id, key, name, load]);

  const getRun = useCallback(async (runId: string): Promise<Run> => {
    const have = runs.current.get(runId);
    if (have) return have;
    const run = await call<Run>(`/runs/${runId}`);
    runs.current.set(runId, run);
    return run;
  }, [call]);

  const put = {
    run: (run: RunSummary) => setView((v) => v && { ...v, runs: upsert(v.runs, run).slice(-20) }),
    note: (note: Note) => setView((v) => v && { ...v, notes: upsert(v.notes, note) }),
    change: (change: Change) => setView((v) => v && { ...v, changes: upsert(v.changes, change) }),
  };
  return { view, error, gone, live, people, call, getRun, put };
}
