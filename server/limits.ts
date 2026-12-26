import type { Env } from './env';
import { Refusal, sha256 } from './http';

/**
 * Daily totals, kept in the database so every server counts together. They sit
 * well under Cloudflare's free allowance: a flood pauses one feature until
 * midnight UTC, and never costs anything.
 */
export const PER_DAY = { rooms: 600, replays: 300, asks: 200, accounts: 200 };
export const ROOMS_PER_VISITOR = 60;

/** Cloudflare sets this header itself. Visitors cannot fake it. */
export const callerOf = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'local';

const today = () => new Date().toISOString().slice(0, 10);

/** Counts one use and says whether it is still within the limit. */
async function withinDay(env: Pick<Env, 'DB'>, what: string, limit: number): Promise<boolean> {
  const row = await env.DB.prepare(
    `INSERT INTO daily (day, what, uses) VALUES (?, ?, 1)
     ON CONFLICT (day, what) DO UPDATE SET uses = uses + 1 WHERE uses < ?
     RETURNING uses`,
  )
    .bind(today(), what, limit)
    .first();
  return row !== null;
}

export async function countToday(env: Pick<Env, 'DB'>, what: keyof typeof PER_DAY): Promise<void> {
  if (await withinDay(env, what, PER_DAY[what])) return;
  throw new Refusal(429, {
    rooms: 'CollabCode has made all the new rooms it can today. Rooms that exist still work.',
    replays: 'CollabCode has saved all the replays it can today. Try again tomorrow.',
    asks: 'The assistant has used up its free answers for today. The built-in checks still work.',
    accounts: 'No more accounts can be made today. Rooms work without one.',
  }[what]);
}

export async function countRoomFor(env: Pick<Env, 'DB'>, caller: string): Promise<void> {
  // A hash that changes every day, so no address is stored.
  const visitor = (await sha256(`${today()} ${caller}`)).slice(0, 24);
  if (!(await withinDay(env, `rooms ${visitor}`, ROOMS_PER_VISITOR))) {
    throw new Refusal(429, `You have made ${ROOMS_PER_VISITOR} rooms today, which is the most for one day.`);
  }
  await countToday(env, 'rooms');
}

export async function slowDown(limiter: RateLimit | undefined, caller: string): Promise<void> {
  const allowed = await limiter?.limit({ key: caller });
  if (allowed && !allowed.success) throw new Refusal(429, 'That is a lot of requests in one minute. Wait a moment.');
}

/** Yesterday's counters are no use to anyone. */
export const forgetOldCounts = (env: Pick<Env, 'DB'>) =>
  env.DB.prepare('DELETE FROM daily WHERE day < ?').bind(today()).run();
