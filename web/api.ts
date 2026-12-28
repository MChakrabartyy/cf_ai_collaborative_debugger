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

const STRENGTH = { watch: 0, edit: 1, owner: 2 };
export const knownRooms = () => read<KnownRoom[]>(ROOMS, []);
export function rememberRoom(room: KnownRoom): void {
  // Opening a weaker link later must not lose the stronger one. The owner's is shown only once.
  const known = knownRooms().find((r) => r.id === room.id);
  if (known && STRENGTH[known.role] > STRENGTH[room.role]) room = { ...room, key: known.key, role: known.role };
  write(ROOMS, [room, ...knownRooms().filter((r) => r.id !== room.id)].slice(0, 100));
}
/** This browser's rooms and the account's as one list. A room in both keeps its stronger link. */
export function mergeRooms(here: KnownRoom[], saved: KnownRoom[]): KnownRoom[] {
  const rooms = new Map(here.map((r) => [r.id, r]));
  for (const s of saved) {
    const h = rooms.get(s.id);
    if (!h) rooms.set(s.id, s);
    else if (STRENGTH[s.role] > STRENGTH[h.role]) rooms.set(s.id, { ...h, key: s.key, role: s.role });
  }
  return [...rooms.values()].sort((a, b) => b.openedAt - a.openedAt);
}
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
