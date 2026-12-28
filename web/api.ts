import type { CreatedRoom, Role } from '../shared/api';
import type { Language } from '../shared/trace';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, { key, method, body }: { key?: string; method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'We could not reach CollabCode. Check your connection and try again.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? 'Something went wrong. Try again in a moment.');
  return data as T;
}

/** A room this browser has opened. The key stays here unless the person signs in. */
export interface KnownRoom {
  id: string;
  key: string;
  role: Role;
  title: string;
  language: Language;
  openedAt: number;
  /** On somebody's account. It is not copied to a second one, because two people may share this browser. */
  saved?: boolean;
}

const ROOMS = 'collabcode.rooms';
const NAME = 'collabcode.name';

function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as T;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows can refuse storage. The room still works, it is just not listed.
  }
}

export const knownRooms = () => read<KnownRoom[]>(ROOMS, []);
export function rememberRoom(room: KnownRoom): void {
  // The owner's link is shown once and can't be reset, so a weaker one must not replace it.
  // An edit link can be reset, so it gives way to the link that worked last.
  const known = knownRooms().find((r) => r.id === room.id);
  if (known?.role === 'owner' && room.role !== 'owner') room = { ...room, key: known.key, role: 'owner' };
  write(ROOMS, [room, ...knownRooms().filter((r) => r.id !== room.id)].slice(0, 100));
}
/** This browser's rooms and the account's as one list. A room in both keeps the owner's link, or else the one opened last. */
export function mergeRooms(here: KnownRoom[], saved: KnownRoom[]): KnownRoom[] {
  const rooms = new Map(here.map((r) => [r.id, r]));
  for (const s of saved) {
    const h = rooms.get(s.id);
    const [last, other] = h && h.openedAt >= s.openedAt ? [h, s] : [s, h];
    rooms.set(s.id, other?.role === 'owner' ? { ...last, key: other.key, role: 'owner' } : last);
  }
  return [...rooms.values()].sort((a, b) => b.openedAt - a.openedAt);
}
/** Puts the rooms this browser opened since the last time, signed in or not, on the account's list. */
export async function saveRooms(): Promise<void> {
  const rooms = knownRooms().filter((r) => !r.saved);
  if (rooms.length === 0) return;
  await api('/me/rooms', { method: 'PUT', body: { rooms } });
  const sent = new Map(rooms.map((r) => [r.id, r.openedAt]));
  write(ROOMS, knownRooms().map((r) => (sent.get(r.id) === r.openedAt ? { ...r, saved: true } : r)));
}
/** After an account is deleted, so that a new one gets these rooms again. */
export const forgetSaves = () => write(ROOMS, knownRooms().map((r) => ({ ...r, saved: false })));
export const forgetRoom = (id: string) => write(ROOMS, knownRooms().filter((r) => r.id !== id));
export const savedName = () => read<string>(NAME, '');
export const saveName = (name: string) => write(NAME, name);

export async function createRoom(body: { title?: string; language?: Language; source?: string; practice?: string }): Promise<string> {
  const room = await api<CreatedRoom>('/rooms', { body });
  return `/r/${room.id}#k=${room.ownerKey}`;
}

export interface Me {
  user: { id: string; login: string; name: string | null; avatar: string | null } | null;
  signIn: boolean;
}
