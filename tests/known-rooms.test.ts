import { afterEach, expect, it, vi } from 'vitest';
import { forgetSaves, knownRooms, mergeRooms, rememberRoom, saveRooms, type KnownRoom } from '../web/api';

const known = (id: string, role: KnownRoom['role'], key: string, openedAt: number): KnownRoom => ({ id, role, key, openedAt, title: id, language: 'python' });

afterEach(() => vi.unstubAllGlobals());

it('puts rooms opened before signing in on the account, once', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  const sent: string[][] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string).rooms.map((r: KnownRoom) => r.id));
    return new Response(null, { status: 204 });
  });
  rememberRoom(known('a', 'owner', 'here', 1));
  rememberRoom(known('b', 'watch', 'here', 2));
  await saveRooms();
  await saveRooms();
  rememberRoom(known('a', 'edit', 'here', 3));
  await saveRooms();
  expect(sent).toEqual([['b', 'a'], ['a']]);
  expect(knownRooms().every((r) => r.saved)).toBe(true);
  forgetSaves();
  await saveRooms();
  expect(sent.at(-1)).toEqual(['a', 'b']);
});

it("keeps the owner's link of a room in the browser and the account, or else the last one that worked", () => {
  const rooms = mergeRooms(
    [known('a', 'watch', 'here', 3), known('b', 'owner', 'here', 2), known('c', 'watch', 'here', 6), known('e', 'edit', 'here', 1)],
    [known('a', 'owner', 'account', 1), known('b', 'watch', 'account', 5), known('c', 'edit', 'account', 1), known('d', 'edit', 'account', 4), known('e', 'watch', 'account', 2)],
  );
  expect(rooms.map((r) => [r.id, r.role, r.key])).toEqual([
    ['c', 'watch', 'here'],
    ['b', 'owner', 'here'],
    ['d', 'edit', 'account'],
    ['a', 'owner', 'account'],
    ['e', 'watch', 'account'],
  ]);
});
