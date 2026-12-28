import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

const MINUTE = 60_000;
/** Writes are saved up this many uses at a time. After a restart the count is at most this much too high. */
const BATCH = 10;

/**
 * Counts uses per visitor and minute. Cloudflare's own rate limiter lets short
 * floods through, because each of its servers counts apart. Everyone here is
 * counted in one place, so the limits hold exactly.
 */
export class LimitsObject extends DurableObject<Env> {
  private readonly counts = new Map<string, { minute: number; uses: number; saved: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS counts (key TEXT PRIMARY KEY, minute INTEGER NOT NULL, uses INTEGER NOT NULL)');
  }

  /** Deletes what was counted in earlier minutes. */
  forget(): void {
    this.ctx.storage.sql.exec('DELETE FROM counts WHERE minute < ?', Math.floor(Date.now() / MINUTE));
  }

  /** Counts one use, and says whether it is within the limit. */
  allow(key: string, limit: number): boolean {
    const { sql } = this.ctx.storage;
    const minute = Math.floor(Date.now() / MINUTE);
    let count = this.counts.get(key);
    if (count?.minute !== minute) {
      const [row] = sql.exec<{ uses: number }>('SELECT uses FROM counts WHERE key = ? AND minute = ?', key, minute).toArray();
      count = { minute, uses: row?.uses ?? 0, saved: row?.uses ?? 0 };
      if (this.counts.size >= 1_000) for (const [k, c] of this.counts) if (c.minute !== minute) this.counts.delete(k);
      this.counts.set(key, count);
    }
    if (count.uses >= limit) return false;
    count.uses++;
    if (count.uses > count.saved) {
      if (count.saved === 0) sql.exec('DELETE FROM counts WHERE minute < ?', minute);
      count.saved = count.uses + BATCH - 1;
      sql.exec('INSERT OR REPLACE INTO counts VALUES (?, ?, ?)', key, minute, count.saved);
    }
    return true;
  }
}
