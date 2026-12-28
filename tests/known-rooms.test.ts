import { expect, it } from 'vitest';
import { mergeRooms, type KnownRoom } from '../web/api';

const known = (id: string, role: KnownRoom['role'], key: string, openedAt: number): KnownRoom => ({ id, role, key, openedAt, title: id, language: 'python' });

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
