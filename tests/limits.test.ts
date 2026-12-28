import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { BYTES, type Counts, countBytes, countReplayFor, countRoomFor, PER_DAY, releaseBytes, PER_VISITOR, WHEN_SCARCE } from '../server/limits';

/** As much of D1 as the counts use. */
function database(): Pick<Counts, 'DB'> {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE daily (day TEXT, what TEXT, uses INTEGER, PRIMARY KEY (day, what))');
  const prepare = (sql: string) => ({ bind: (...values: (string | number)[]) => ({ first: async () => db.prepare(sql).get(...values) ?? null, run: async () => db.prepare(sql).run(...values) }) });
  return { DB: { prepare } } as Pick<Counts, 'DB'>;
}

it.each([['rooms', countRoomFor], ['replays', countReplayFor]] as const)('keeps half of the %s of a day from a few busy visitors', async (what, count) => {
  const env = database();
  const take = async (visitor: string) => {
    let made = 0;
    try {
      for (;;) {
        await count(env, visitor);
        made++;
      }
    } catch (error) {
      return { made, why: (error as Error).message };
    }
  };
  expect((await take('first')).made).toBe(PER_VISITOR[what]);
  let made = PER_VISITOR[what];
  for (let i = 0; i < 20; i++) made += (await take(`busy ${i}`)).made;
  expect(made).toBeLessThan(PER_DAY[what] * 0.75);
  const late = await take('somebody else');
  expect(late.made).toBe(WHEN_SCARCE[what]);
  expect(late.why).toContain('busy today');
});

it('limits what is stored for one visitor, for a day and in all', async () => {
  const env = database();
  const { visitor, scarce, day, kept } = BYTES.rooms;
  await countBytes(env, 'a', 'rooms', visitor);
  await expect(countBytes(env, 'a', 'rooms', 1)).rejects.toThrow('one person');
  for (let used = visitor, i = 0; used < day / 2; used += visitor, i++) await countBytes(env, `b${i}`, 'rooms', visitor);
  await expect(countBytes(env, 'c', 'rooms', scarce + 1)).rejects.toThrow('one person');
  await countBytes(env, 'c', 'rooms', scarce);
  // Replays are counted apart.
  await countBytes(env, 'a', 'replays', BYTES.replays.visitor);

  const full = database();
  await full.DB.prepare("INSERT INTO daily VALUES ('always', 'bytes in rooms', ?)").bind(kept).run();
  await expect(countBytes(full, 'a', 'rooms', 10)).rejects.toThrow('no space left');
  await releaseBytes(full, 'rooms', 10);
  await countBytes(full, 'a', 'rooms', 10);
});
