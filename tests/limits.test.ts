import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { type Counts, countReplayFor, countRoomFor, PER_DAY, PER_VISITOR, WHEN_SCARCE } from '../server/limits';

/** As much of D1 as the counts use. */
function database(): Pick<Counts, 'DB'> {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE daily (day TEXT, what TEXT, uses INTEGER, PRIMARY KEY (day, what))');
  const prepare = (sql: string) => ({ bind: (...values: (string | number)[]) => ({ first: async () => db.prepare(sql).get(...values) ?? null }) });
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
