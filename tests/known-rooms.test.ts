import { expect, it } from 'vitest';
import { mergeRooms, type KnownRoom } from '../web/api';

const known = (id: string, role: KnownRoom['role'], key: string, openedAt: number): KnownRoom => ({ id, role, key, openedAt, title: id, language: 'python' });

it('keeps the stronger link of a room that is in the browser and the account', () => {
  const rooms = mergeRooms(
    [known('a', 'watch', 'here', 3), known('b', 'owner', 'here', 2), known('c', 'edit', 'here', 1)],
    [known('a', 'owner', 'account', 1), known('b', 'watch', 'account', 5), known('d', 'edit', 'account', 4)],
  );
  expect(rooms.map((r) => [r.id, r.role, r.key])).toEqual([
    ['d', 'edit', 'account'],
    ['a', 'owner', 'account'],
    ['b', 'owner', 'here'],
    ['c', 'edit', 'here'],
  ]);
});
