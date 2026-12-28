import { Refusal, sha256 } from './http';
import { network } from './network';

/** What the counting needs from Cloudflare. Spelled out here so that it can be tested without it. */
export interface Counts {
  DB: { prepare(sql: string): { bind(...values: (string | number)[]): { first<T>(): Promise<T | null>; run(): Promise<unknown> } } };
  LIMITS: { getByName(name: string): { allow(key: string, limit: number): Promise<boolean>; forget(): Promise<void> } };
}

/**
 * Daily totals, kept in the database so every server counts together. They sit
 * well under Cloudflare's free allowance: a flood pauses one feature until
 * midnight UTC, and never costs anything.
 */
export const PER_DAY = { rooms: 600, replays: 300, accounts: 200 };
/** Rooms written to the lists that accounts keep. */
export const SAVES_PER_DAY = { account: 500, total: 10_000 };
export const PER_VISITOR = { rooms: 60, replays: 30 };
/** What one visitor gets once half of a daily total is gone. So a few busy visitors cannot take what is left. */
export const WHEN_SCARCE = { rooms: 5, replays: 3 };
/** For one visitor. */
export const PER_MINUTE = { requests: 240, rooms: 20 };

/** Cloudflare sets this header itself. Visitors cannot fake it. */
export const callerOf = (request: Request) => network(request.headers.get('CF-Connecting-IP') ?? 'local');

const today = () => new Date().toISOString().slice(0, 10);

/** Counts some uses, unless they would go over the limit, and says whether they fitted. */
async function withinDay(env: Pick<Counts, 'DB'>, what: string, limit: number, uses = 1): Promise<boolean> {
  const row = await env.DB.prepare(
    `INSERT INTO daily (day, what, uses) VALUES (?1, ?2, ?3)
     ON CONFLICT (day, what) DO UPDATE SET uses = uses + ?3 WHERE uses + ?3 <= ?4
     RETURNING uses`,
  )
    .bind(today(), what, uses, limit)
    .first();
  return row !== null;
}

export async function countToday(env: Pick<Counts, 'DB'>, what: keyof typeof PER_DAY): Promise<void> {
  if (await withinDay(env, what, PER_DAY[what])) return;
  throw new Refusal(429, {
    rooms: 'CollabCode has made all the new rooms it can today. Rooms that exist still work.',
    replays: 'CollabCode has saved all the replays it can today. Try again tomorrow.',
    accounts: 'No more accounts can be made today. Rooms work without one.',
  }[what]);
}

/** One visitor reaches their own limit long before the total, so they cannot use it up for everyone. */
async function countFor(env: Pick<Counts, 'DB'>, caller: string, what: keyof typeof PER_VISITOR): Promise<void> {
  // A hash that changes every day, so no address is stored.
  const visitor = (await sha256(`${today()} ${caller}`)).slice(0, 24);
  const total = await env.DB.prepare('SELECT uses FROM daily WHERE day = ? AND what = ?').bind(today(), what).first<{ uses: number }>();
  const scarce = (total?.uses ?? 0) >= PER_DAY[what] / 2;
  const most = (scarce ? WHEN_SCARCE : PER_VISITOR)[what];
  if (!(await withinDay(env, `${what} ${visitor}`, most))) {
    throw new Refusal(429, scarce
      ? `CollabCode is busy today, so one person can make ${most} ${what}. You have reached that. Try again tomorrow.`
      : `You have made ${most} ${what} today, which is the most for one day.`);
  }
  await countToday(env, what);
}
export const countRoomFor = (env: Pick<Counts, 'DB'>, caller: string) => countFor(env, caller, 'rooms');
export const countReplayFor = (env: Pick<Counts, 'DB'>, caller: string) => countFor(env, caller, 'replays');

export async function countSaves(env: Pick<Counts, 'DB'>, userId: string, rooms: number): Promise<void> {
  if (await withinDay(env, `saves ${userId}`, SAVES_PER_DAY.account, rooms) && await withinDay(env, 'saves', SAVES_PER_DAY.total, rooms)) return;
  throw new Refusal(429, 'Your list of rooms has changed too often today. It is still kept in this browser.');
}

/** How many counters share the work. Fixed, so what they store cannot grow with the number of visitors. */
const COUNTERS = 32;
/** Visitors this server already knows are over their limit, so that a flood does not keep the counters busy. */
const refused = new Map<string, number>();

/** Every request counts. A new room counts here and in the daily totals. */
export async function slowDown(env: Pick<Counts, 'LIMITS'>, what: keyof typeof PER_MINUTE, caller: string): Promise<void> {
  const visitor = (await sha256(`${today()} ${caller}`)).slice(0, 24);
  const key = `${what} ${visitor}`;
  const minute = Math.floor(Date.now() / 60_000);
  if (refused.get(key) !== minute) {
    const counter = env.LIMITS.getByName(String(parseInt(visitor.slice(0, 6), 16) % COUNTERS));
    if (await counter.allow(key, PER_MINUTE[what])) return;
    if (refused.size > 5_000) refused.clear();
    refused.set(key, minute);
  }
  throw new Refusal(429, 'That is a lot of requests in one minute. Wait a moment.');
}

/** Yesterday's counters are no use to anyone. */
export async function forgetOldCounts(env: Counts): Promise<void> {
  await env.DB.prepare('DELETE FROM daily WHERE day < ?').bind(today()).run();
  await Promise.all(Array.from({ length: COUNTERS }, (_, i) => env.LIMITS.getByName(String(i)).forget()));
}
