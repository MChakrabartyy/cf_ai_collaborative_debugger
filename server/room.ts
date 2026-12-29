import { DurableObject } from 'cloudflare:workers';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { Hono } from 'hono';
import * as sync from 'y-protocols/sync';
import * as Y from 'yjs';
import { z } from 'zod';
import type { Change, CreatedRoom, LiveEvent, Note, Replay, Role, RoomView, RunSummary } from '../shared/api';
import { MAX_SOURCE_LENGTH, MAX_STEPS, type Language, type Run } from '../shared/trace';
import type { Env } from './env';
import { callerOf, countBytes, countReplayFor, releaseBytes, visitorOf } from './limits';
import { bearer, onError, randomId, readJson, Refusal } from './http';
import { isOwnPresence } from './presence';

const SYNC = 0;
const AWARENESS = 1;
const MAX_CONNECTIONS = 40;
/** Kept for the owner, who can then see who fills the room and reset the link. */
const OWNER_PLACES = 5;
/** Fewer than the room holds, so people with a watch link can never keep the editors out. */
const MAX_WATCHING = 25;
const MAX_MESSAGE_BYTES = 256_000;
const MAX_RUN_BODY = 1_600_000;
const MAX_NOTES = 500;
const MAX_REPLAYS = 20;
const KEEP_RUNS = 20;
const MAX_DOC_BYTES = 1_500_000;
const MESSAGES_PER_10_S = { owner: 600, edit: 600, watch: 200 };
/**
 * Typing and cursors go out together at most this often, whoever they come from. So the work of
 * passing them on depends on the number of people in the room and not on how much each one sends.
 */
const EDITORS_MS = 50;
const WATCHERS_MS = 1_000;
/** A room takes storage in parts of this size, and each part counts towards the limits of whoever needed it. */
export const STORAGE_BLOCK = 128 * 1024;
/** What the database may need on top of the data itself. It grows in pages of 4 KB. */
const SPARE = 16 * 1024;
const DAY = 86_400_000;
export const KEEP_DAYS = 90;

const name = z.string().trim().min(1, 'Add a name.').max(40);
const value = z.object({
  kind: z.enum(['number', 'text', 'boolean', 'nothing', 'list', 'object', 'function', 'other']),
  text: z.string().max(400),
  ref: z.number().int().positive().optional(),
});
const index = z.number().int().nonnegative();
const RunBody = z.object({
  by: name,
  source: z.string().max(MAX_SOURCE_LENGTH),
  language: z.enum(['javascript', 'python']),
  steps: z
    .array(
      z.object({
        line: z.number().int().positive(),
        event: z.enum(['line', 'loop', 'test', 'return']),
        fn: z.string().max(200).nullable(),
        frame: z.number().int().nonnegative(),
        call: index.optional(),
        depth: z.number().int().nonnegative(),
        values: z.record(z.string(), value),
        result: value.optional(),
        printed: z.number().int().nonnegative(),
      }),
    )
    .max(MAX_STEPS),
  calls: z
    .record(z.string().regex(/^\d{1,7}$/), z.object({ fn: z.string().max(200).nullable(), caller: index.nullable(), line: index.nullable(), frame: index.optional() }))
    .optional(),
  output: z.array(z.string()),
  ending: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('finished') }),
    z.object({ kind: z.literal('error'), message: z.string().max(1000), line: z.number().int().positive().nullable() }),
    z.object({ kind: z.literal('stopped'), reason: z.enum(['time', 'steps', 'size']) }),
  ]),
}).refine(
  // Pages cut the output into one piece for each step, so the pieces may not overlap.
  ({ steps, output }) => steps.every((s, i) => s.printed >= (steps[i - 1]?.printed ?? 0) && s.printed <= output.length),
  'Each step must have printed at least as much as the one before it, and no more than the output holds.',
);
const NoteBody = z.object({
  by: name,
  text: z.string().trim().min(1, 'Write something first.').max(2000),
  runId: z.string().nullable().default(null),
  step: z.number().int().nonnegative().nullable().default(null),
  kind: z.enum(['person', 'assistant', 'tool']).default('person'),
});
const ChangeBody = z.object({
  by: name,
  why: z.string().trim().min(1).max(500),
  find: z.string().min(1).max(5000),
  replace: z.string().max(5000),
});

interface Attachment {
  role: Role;
  /** The number the others know this person by. */
  client: number;
  /** Known only to the browser tab that picked the number, so nobody else can use it. */
  tab: string;
  /** Who the storage that they fill counts for. A hash, not an address. */
  visitor: string;
  /** It has been sent the whole text. */
  asked?: boolean;
}

export interface Seed {
  title: string;
  language: Language;
  source: string;
  practice: string | null;
}

const sizeOf = (data: unknown) => new TextEncoder().encode(JSON.stringify(data)).byteLength;
/** Recordings repeat themselves, so they take about a tenth of the space this way. */
const gzip = (text: string) => new Response(new Response(text).body!.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const gunzip = (data: ArrayBuffer) => new Response(new Response(data).body!.pipeThrough(new DecompressionStream('gzip'))).text();

/**
 * One room. Holds the shared text, the recorded runs, notes and suggested
 * changes, and every live connection. It sleeps when nobody is typing.
 */
export class RoomObject extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql;
  private readonly app = this.routes();
  private doc: Y.Doc | null = null;
  private docBytes = 0;
  /** Replays on their way to the database, and whether the room is being deleted meanwhile. */
  private readonly sharing = new Set<Promise<unknown>>();
  private removing = false;
  private readonly traffic = new WeakMap<WebSocket, { since: number; count: number }>();
  /** The newest place of each person who moved and the text that was typed, until they are passed on. */
  private readonly moved = new Map<number, Uint8Array>();
  private typed: Uint8Array[] = [];
  private passing: { timer: ReturnType<typeof setTimeout>; at: number } | null = null;
  private passedAt = 0;
  private unsaved: Uint8Array[] = [];
  private unsavedBytes = 0;
  private saving: ReturnType<typeof setTimeout> | null = null;
  /** Bytes waiting to be counted, and the count that is under way. */
  private coming = 0;
  private paying: Promise<void> | null = null;
  /** Until when typing is refused because there is no space for it. */
  private fullUntil = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answers keep-alive pings without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  ping(): string {
    return 'ok';
  }

  // ---- Making and removing -------------------------------------------------

  async create(id: string, seed: Seed): Promise<CreatedRoom> {
    if (this.exists()) throw new Error('This room already exists.');
    this.sql.exec(`
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE keys (role TEXT PRIMARY KEY, key TEXT NOT NULL);
      CREATE TABLE doc (id INTEGER PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE runs (id TEXT PRIMARY KEY, number INTEGER NOT NULL, summary TEXT NOT NULL, data BLOB NOT NULL);
      CREATE TABLE notes (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE changes (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE replays (id TEXT PRIMARY KEY, bytes INTEGER NOT NULL);
    `);
    this.set('id', id);
    this.set('paid', String(STORAGE_BLOCK));
    this.set('title', seed.title);
    this.set('language', seed.language);
    if (seed.practice) this.set('practice', seed.practice);
    this.set('createdAt', String(Date.now()));
    const keys = { owner: randomId(22), edit: randomId(22), watch: randomId(22) };
    for (const [role, key] of Object.entries(keys)) this.sql.exec('INSERT INTO keys VALUES (?, ?)', role, key);
    this.document().getText('code').insert(0, seed.source);
    this.save();
    await this.keepAlive();
    return { id, ownerKey: keys.owner, editKey: keys.edit, watchKey: keys.watch };
  }

  /** Runs once a day at most. Removes rooms that nobody has opened for 90 days. */
  override async alarm(): Promise<void> {
    if (!this.exists()) return;
    const idle = Date.now() - Number(this.get('usedAt') ?? 0);
    if (idle >= KEEP_DAYS * DAY && this.ctx.getWebSockets().length === 0) await this.remove();
    else await this.ctx.storage.setAlarm(Date.now() + Math.max(DAY, KEEP_DAYS * DAY - idle));
  }

  private async keepAlive(): Promise<void> {
    const last = Number(this.get('usedAt') ?? 0);
    if (Date.now() - last < DAY) return;
    this.set('usedAt', String(Date.now()));
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + KEEP_DAYS * DAY);
  }

  private async remove(): Promise<void> {
    if (this.removing) return;
    this.removing = true;
    try {
      await this.removeAll();
    } finally {
      this.removing = false;
    }
  }

  private async removeAll(): Promise<void> {
    // A replay that arrived after this would stay public with nobody left to delete it.
    await Promise.allSettled(this.sharing);
    const paid = this.paid();
    const replays = this.sql.exec<{ id: string; bytes: number }>('SELECT id, bytes FROM replays').toArray();
    if (replays.length > 0) {
      const drop = this.env.DB.prepare('DELETE FROM replays WHERE id = ?');
      await this.env.DB.batch(replays.map((r) => drop.bind(r.id)));
      await releaseBytes(this.env, 'replays', replays.reduce((sum, r) => sum + r.bytes, 0));
      this.sql.exec('DELETE FROM replays');
    }
    this.send({ type: 'gone', reason: 'deleted' });
    for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'deleted');
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    this.unsaved = [];
    this.unsavedBytes = 0;
    if (this.passing) clearTimeout(this.passing.timer);
    this.passing = null;
    this.typed = [];
    this.doc = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    await releaseBytes(this.env, 'rooms', paid);
  }

  // ---- Paying for storage --------------------------------------------------

  private paid(): number {
    return Number(this.get('paid') ?? 0);
  }

  /** Counts space for some bytes and then stores them. If there is no space, nothing is stored. */
  private async keep<T>(visitor: string, bytes: number, store: () => T): Promise<T> {
    this.coming += bytes;
    try {
      for (;;) {
        if (this.removing || !this.exists()) throw new Refusal(404, 'This room was deleted.');
        // Space that was freed is used again.
        const short = this.sql.databaseSize + SPARE + this.unsavedBytes + this.coming - this.paid();
        if (short <= 0) return store();
        // One at a time. Whoever waited looks again, and pays for what is still missing.
        if (this.paying) await this.paying.catch(() => {});
        else await (this.paying = this.pay(visitor, short).finally(() => (this.paying = null)));
      }
    } finally {
      this.coming -= bytes;
    }
  }

  private async pay(visitor: string, short: number): Promise<void> {
    const bytes = Math.ceil(short / STORAGE_BLOCK) * STORAGE_BLOCK;
    await countBytes(this.env, visitor, 'rooms', bytes);
    if (this.removing || !this.exists()) {
      await releaseBytes(this.env, 'rooms', bytes);
      throw new Refusal(404, 'This room was deleted.');
    }
    this.set('paid', String(this.paid() + bytes));
  }

  /** Gives back what a replay took, once. */
  private async forgetReplay(id: string): Promise<void> {
    if (!this.exists()) return;
    const [row] = this.sql.exec<{ bytes: number }>('DELETE FROM replays WHERE id = ? RETURNING bytes', id).toArray();
    if (row) await releaseBytes(this.env, 'replays', row.bytes);
  }

  // ---- Requests ------------------------------------------------------------

  override fetch(request: Request): Response | Promise<Response> {
    return this.app.fetch(request);
  }

  private routes() {
    const app = new Hono<{ Variables: { role: Role } }>().basePath('/api/rooms/:id');
    app.onError(onError);
    app.notFound((c) => c.json({ error: 'There is nothing at this address.' }, 404));

    app.use(async (c, next) => {
      const live = c.req.header('Upgrade') === 'websocket';
      const key = live
        ? (c.req.header('Sec-WebSocket-Protocol')?.split(',')[1]?.trim() ?? null)
        : bearer(c.req.raw);
      c.set('role', this.roleFor(key));
      await this.keepAlive();
      await next();
    });
    const can = (role: Role, need: 'edit' | 'owner') => {
      if (role === 'owner' || role === need) return;
      throw new Refusal(403, need === 'edit' ? 'This link can only watch.' : 'Only the person who made the room can do this.');
    };

    app.get('/', (c) => c.json(this.view(c.get('role'))));

    app.patch('/', async (c) => {
      can(c.get('role'), 'edit');
      const body = await readJson(c.req.raw, z.object({
        title: z.string().trim().min(1, 'Add a title.').max(80).optional(),
        language: z.enum(['javascript', 'python']).optional(),
      }));
      if (body.title) this.set('title', body.title);
      if (body.language) this.set('language', body.language);
      this.send({ type: 'room', title: this.get('title')!, language: this.get('language') as Language });
      return c.json(this.view(c.get('role')));
    });

    app.delete('/', async (c) => {
      can(c.get('role'), 'owner');
      await this.remove();
      return c.body(null, 204);
    });

    app.get('/links', (c) => {
      can(c.get('role'), 'edit');
      return c.json({ edit: this.keyOf('edit'), watch: this.keyOf('watch') });
    });

    app.post('/links/:which/reset', (c) => {
      can(c.get('role'), 'owner');
      const which = c.req.param('which');
      if (which !== 'edit' && which !== 'watch') throw new Refusal(404, 'There is no such link.');
      this.sql.exec('UPDATE keys SET key = ? WHERE role = ?', randomId(22), which);
      for (const ws of this.ctx.getWebSockets()) {
        if ((ws.deserializeAttachment() as Attachment).role !== which) continue;
        ws.send(JSON.stringify({ type: 'gone', reason: 'link-reset' } satisfies LiveEvent));
        ws.close(4003, 'link reset');
      }
      return c.json({ edit: this.keyOf('edit'), watch: this.keyOf('watch') });
    });

    app.get('/live', (c) => this.join(c.req.raw, c.get('role')));

    app.get('/runs', (c) => c.json(this.runs()));

    app.post('/runs', async (c) => {
      can(c.get('role'), 'edit');
      const { by, ...recording } = await readJson(c.req.raw, RunBody, MAX_RUN_BODY);
      // The number is given after the waiting, so that two runs at once cannot get the same one.
      const id = randomId(10);
      const startedAt = Date.now();
      const packed = await gzip(JSON.stringify(recording));
      const summary = await this.keep(await visitorOf(callerOf(c.req.raw)), packed.byteLength, () => {
        const last = this.sql.exec<{ n: number | null }>('SELECT MAX(number) AS n FROM runs').one().n ?? 0;
        const run: Run = { id, number: last + 1, ranBy: by, startedAt, ...recording };
        const summary = summarise(run);
        this.sql.exec('INSERT INTO runs VALUES (?, ?, ?, ?)', run.id, run.number, JSON.stringify(summary), packed);
        this.sql.exec('DELETE FROM runs WHERE number <= ?', run.number - KEEP_RUNS);
        return summary;
      });
      this.send({ type: 'run', run: summary });
      return c.json(summary, 201);
    });

    app.get('/runs/:run', async (c) => c.json(await this.run(c.req.param('run'))));

    app.post('/runs/:run/replay', async (c) => {
      can(c.get('role'), 'edit');
      const run = await this.run(c.req.param('run'));
      const full = () => {
        const { n } = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM replays').one();
        if (n >= MAX_REPLAYS) throw new Refusal(409, `This room has ${MAX_REPLAYS} replays, which is the most it can share. Delete one first.`);
      };
      full();
      await countReplayFor(this.env, callerOf(c.req.raw));
      if (this.removing || !this.exists()) throw new Refusal(404, 'This room was deleted.');
      const replay: Replay = {
        id: randomId(12),
        title: this.get('title')!,
        run,
        notes: this.notes().filter((n) => n.runId === run.id),
        createdAt: Date.now(),
      };
      const data = JSON.stringify(replay);
      const bytes = new TextEncoder().encode(data).byteLength;
      await countBytes(this.env, await visitorOf(callerOf(c.req.raw)), 'replays', bytes);
      if (this.removing || !this.exists()) {
        await releaseBytes(this.env, 'replays', bytes);
        throw new Refusal(404, 'This room was deleted.');
      }
      try {
        full();
      } catch (error) {
        await releaseBytes(this.env, 'replays', bytes);
        throw error;
      }
      // Noted here first, so that deleting the room always finds it.
      this.sql.exec('INSERT INTO replays VALUES (?, ?)', replay.id, bytes);
      const saving = this.env.DB.prepare('INSERT INTO replays (id, created_at, data) VALUES (?, ?, ?)')
        .bind(replay.id, replay.createdAt, data)
        .run();
      this.sharing.add(saving);
      try {
        await saving;
      } catch (error) {
        // It may have been stored all the same. If this fails too, the note above stays.
        await this.env.DB.prepare('DELETE FROM replays WHERE id = ?').bind(replay.id).run();
        await this.forgetReplay(replay.id);
        throw error;
      } finally {
        this.sharing.delete(saving);
      }
      if (this.removing || !this.exists()) throw new Refusal(404, 'This room was deleted.');
      return c.json({ id: replay.id }, 201);
    });

    app.delete('/replays/:replay', async (c) => {
      can(c.get('role'), 'edit');
      const id = c.req.param('replay');
      if (this.sql.exec('SELECT id FROM replays WHERE id = ?', id).toArray().length === 0) {
        throw new Refusal(404, 'This room has no such replay.');
      }
      await this.env.DB.prepare('DELETE FROM replays WHERE id = ?').bind(id).run();
      await this.forgetReplay(id);
      return c.body(null, 204);
    });

    app.post('/notes', async (c) => {
      can(c.get('role'), 'edit');
      const body = await readJson(c.req.raw, NoteBody);
      const note = await this.keep(await visitorOf(callerOf(c.req.raw)), sizeOf(body), () => {
        if (body.runId !== null) {
          const run = this.runs().find((r) => r.id === body.runId);
          if (!run) throw new Refusal(404, 'That run is no longer in the room.');
          if (body.step !== null && body.step >= run.stepCount) throw new Refusal(400, `That run has ${run.stepCount} steps.`);
        }
        const step = body.runId === null ? null : body.step;
        return this.addNote({ runId: body.runId, step, author: body.by, kind: body.kind, text: body.text });
      });
      return c.json(note, 201);
    });

    app.delete('/notes/:note', (c) => {
      can(c.get('role'), 'edit');
      this.sql.exec('DELETE FROM notes WHERE id = ?', c.req.param('note'));
      this.send({ type: 'note-removed', id: c.req.param('note') });
      return c.body(null, 204);
    });

    app.post('/changes', async (c) => {
      can(c.get('role'), 'edit');
      const body = await readJson(c.req.raw, ChangeBody);
      const change = await this.keep(await visitorOf(callerOf(c.req.raw)), sizeOf(body), () => {
        const count = this.source().split(body.find).length - 1;
        if (count !== 1) {
          throw new Refusal(409, count === 0 ? 'The text to change is not in the code.' : `The text to change appears ${count} times. Include more of the line.`);
        }
        return this.addChange(body.by, body.why, body.find, body.replace);
      });
      return c.json(change, 201);
    });

    app.post('/changes/:change', async (c) => {
      can(c.get('role'), 'edit');
      const body = await readJson(c.req.raw, z.object({ by: name, decision: z.enum(['accept', 'decline']) }));
      const read = () => {
        const row = this.sql.exec<{ data: string }>('SELECT data FROM changes WHERE id = ?', c.req.param('change')).toArray()[0];
        if (!row) throw new Refusal(404, 'There is no such change.');
        const change = JSON.parse(row.data) as Change;
        if (change.status !== 'open') throw new Refusal(409, `This change was already ${change.status}.`);
        return change;
      };
      const change = await this.keep(await visitorOf(callerOf(c.req.raw)), sizeOf(read()), () => {
        const change = read(); // Someone else may have decided while the space was counted.
        change.decidedBy = body.by;
        change.status = body.decision === 'decline' ? 'declined' : this.apply(change) ? 'accepted' : 'outdated';
        this.sql.exec('UPDATE changes SET data = ? WHERE id = ?', JSON.stringify(change), change.id);
        return change;
      });
      this.send({ type: 'change', change });
      return c.json(change);
    });

    return app;
  }

  // ---- Live connections ----------------------------------------------------

  private async join(request: Request, role: Role): Promise<Response> {
    const visitor = await visitorOf(callerOf(request));
    if (this.removing || !this.exists()) throw new Refusal(404, 'This room was deleted.');
    if (request.headers.get('Upgrade') !== 'websocket') throw new Refusal(426, 'This address is for live connections.');
    const query = new URL(request.url).searchParams;
    const [client, tab] = [Number(query.get('client')), query.get('tab') ?? ''];
    if (!Number.isInteger(client) || client < 1 || client > 0xffffffff || !/^[\w-]{16,64}$/.test(tab)) throw new Refusal(400, 'This is not a connection from a room.');
    const before = this.connected(client);
    if (before && (before.deserializeAttachment() as Attachment).tab !== tab) throw new Refusal(409, 'Someone else in the room has this number.');
    // The same tab came back before its old connection was noticed to be dead.
    before?.close(4000, 'replaced');
    if (this.open().length >= MAX_CONNECTIONS + (role === 'owner' ? OWNER_PLACES : 0)) throw new Refusal(503, `This room is full. It holds ${MAX_CONNECTIONS} people.`);
    const watching = () => this.open().filter((ws) => (ws.deserializeAttachment() as Attachment | null)?.role === 'watch').length;
    if (role === 'watch' && watching() >= MAX_WATCHING) throw new Refusal(503, `${MAX_WATCHING} people are watching this room, which is the most it takes.`);
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    ours.serializeAttachment({ role, client, tab, visitor } satisfies Attachment);

    const hello = encoding.createEncoder();
    encoding.writeVarUint(hello, SYNC);
    sync.writeSyncStep1(hello, this.document());
    ours.send(encoding.toUint8Array(hello));
    // Cursors are not stored, so ask everyone to say where they are.
    this.send({ type: 'who' });
    return new Response(null, { status: 101, webSocket: theirs, headers: { 'Sec-WebSocket-Protocol': 'collabcode' } });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (ws.readyState !== WebSocket.OPEN) return; // Sent before it noticed that we hung up.
    // A ping is answered without waking the room, and a room's page sends no other text.
    if (typeof message === 'string') return ws.close(1003, 'unexpected text');
    if (message.byteLength > MAX_MESSAGE_BYTES) return ws.close(1009, 'too large');
    const attachment = ws.deserializeAttachment() as Attachment;
    const { role, client } = attachment;
    if (this.tooMany(ws, role)) return ws.close(1008, 'too many messages');
    try {
      const decoder = decoding.createDecoder(new Uint8Array(message));
      const type = decoding.readVarUint(decoder);
      if (type === AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        if (decoding.hasContent(decoder) || !isOwnPresence(update, client)) return;
        this.moved.set(client, update);
        return this.passSoon(role === 'watch' ? WATCHERS_MS : EDITORS_MS);
      }
      if (type !== SYNC) return;

      const doc = this.document();
      const step = decoding.readVarUint(decoder);
      if (step === sync.messageYjsSyncStep1) {
        // The answer is the whole text, which each connection needs once.
        if (attachment.asked) return ws.close(1008, 'asked twice');
        ws.serializeAttachment({ ...attachment, asked: true } satisfies Attachment);
        const reply = encoding.createEncoder();
        encoding.writeVarUint(reply, SYNC);
        sync.readSyncStep1(decoder, reply, doc);
        ws.send(encoding.toUint8Array(reply));
      } else if (role !== 'watch') {
        if (Date.now() < this.fullUntil) return ws.close(1009, 'no space');
        const update = decoding.readVarUint8Array(decoder);
        await this.keep(attachment.visitor, update.byteLength, () => {
          // Most of a long history is text that was replaced since, so drop that before saying no.
          if (this.docBytes > MAX_DOC_BYTES) this.compact();
          if (this.docBytes > MAX_DOC_BYTES) return ws.close(1009, 'room is full');
          Y.applyUpdate(this.document(), update);
        });
      }
    } catch (error) {
      if (error instanceof Refusal) {
        // No more is taken for a minute, so that asking again and again costs nothing.
        this.fullUntil = Date.now() + 60_000;
        return ws.close(1009, 'no space');
      }
      console.error(error);
      ws.close(1007, 'unreadable message');
    }
  }

  /** The first change after a quiet moment goes out at once. */
  private passSoon(every: number): void {
    const at = Math.max(Date.now(), this.passedAt + every);
    if (this.passing && this.passing.at <= at) return;
    if (this.passing) clearTimeout(this.passing.timer);
    this.passing = { at, timer: setTimeout(() => this.passOn(), at - Date.now()) };
  }

  private passOn(): void {
    this.passing = null;
    this.passedAt = Date.now();
    if (this.typed.length > 0) {
      const text = encoding.createEncoder();
      encoding.writeVarUint(text, SYNC);
      sync.writeUpdate(text, this.typed.length === 1 ? this.typed[0]! : Y.mergeUpdates(this.typed));
      this.typed = [];
      this.relay(encoding.toUint8Array(text));
    }
    if (this.moved.size === 0) return;
    const all = encoding.createEncoder();
    encoding.writeVarUint(all, this.moved.size);
    // Each update is a count of one, in one byte, and then its entry.
    for (const update of this.moved.values()) encoding.writeUint8Array(all, update.subarray(1));
    this.moved.clear();
    const out = encoding.createEncoder();
    encoding.writeVarUint(out, AWARENESS);
    encoding.writeVarUint8Array(out, encoding.toUint8Array(all));
    this.relay(encoding.toUint8Array(out));
  }

  /** Fast typing is far below this. It stops a script from using up the day's allowance. */
  private tooMany(ws: WebSocket, role: Role): boolean {
    const now = Date.now();
    let seen = this.traffic.get(ws);
    if (!seen || now - seen.since > 10_000) this.traffic.set(ws, (seen = { since: now, count: 0 }));
    seen.count++;
    return seen.count > MESSAGES_PER_10_S[role];
  }

  override webSocketClose(ws: WebSocket): void {
    // Finishes the goodbye. Without this the browser waits for it for a long time.
    ws.close(1000);
    this.left(ws);
  }

  override webSocketError(ws: WebSocket): void {
    this.left(ws);
  }

  private left(ws: WebSocket): void {
    const { client } = ws.deserializeAttachment() as Attachment;
    if (!this.connected(client)) {
      this.moved.delete(client);
      this.send({ type: 'left', client }, ws);
    }
    if (this.unsaved.length > 0) this.save();
  }

  private open(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private connected(client: number): WebSocket | undefined {
    return this.open().find((ws) => (ws.deserializeAttachment() as Attachment | null)?.client === client);
  }

  private send(event: LiveEvent, except?: WebSocket): void {
    this.relay(JSON.stringify(event), except);
  }

  private relay(message: string | ArrayBuffer | Uint8Array, except?: unknown): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(message);
      } catch {
        // Already closing. Its close event tidies up.
      }
    }
  }

  // ---- The shared text -----------------------------------------------------

  private document(): Y.Doc {
    if (this.doc) return this.doc;
    const doc = new Y.Doc();
    for (const row of this.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM doc ORDER BY id')) {
      Y.applyUpdate(doc, new Uint8Array(row.data));
      this.docBytes += row.data.byteLength;
    }
    doc.on('update', (update: Uint8Array) => {
      this.typed.push(update);
      this.passSoon(EDITORS_MS);
      this.unsaved.push(update);
      this.unsavedBytes += update.byteLength;
      this.docBytes += update.byteLength;
      // One write for a second of typing, to stay inside the free allowance.
      this.saving ??= setTimeout(() => this.save(), 1000);
    });
    this.doc = doc;
    return doc;
  }

  private save(): void {
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    if (this.unsaved.length === 0 || !this.exists()) return;
    if (this.docBytes > MAX_DOC_BYTES || this.savedParts() >= 50) return this.compact();
    this.sql.exec('INSERT INTO doc (data) VALUES (?)', Y.mergeUpdates(this.unsaved));
    this.unsaved = [];
    this.unsavedBytes = 0;
    this.send({ type: 'saved' });
  }

  private savedParts(): number {
    return this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM doc').one().n;
  }

  /** Stores the text as one part, without what was deleted from it. */
  private compact(): void {
    if (!this.exists() || (this.unsaved.length === 0 && this.savedParts() <= 1)) return;
    const whole = Y.encodeStateAsUpdate(this.document());
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM doc');
      this.sql.exec('INSERT INTO doc (data) VALUES (?)', whole);
    });
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    this.docBytes = whole.byteLength;
    this.unsaved = [];
    this.unsavedBytes = 0;
    this.send({ type: 'saved' });
  }

  private source(): string {
    return this.document().getText('code').toString();
  }

  private apply(change: Change): boolean {
    const source = this.source();
    const at = source.indexOf(change.find);
    if (at < 0 || source.indexOf(change.find, at + 1) >= 0) return false;
    const text = this.document().getText('code');
    this.document().transact(() => {
      text.delete(at, change.find.length);
      text.insert(at, change.replace);
    });
    this.save();
    return true;
  }

  // ---- Stored things -------------------------------------------------------

  private exists(): boolean {
    return this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'meta'").toArray().length > 0;
  }

  private get(key: string): string | null {
    return this.sql.exec<{ value: string }>('SELECT value FROM meta WHERE key = ?', key).toArray()[0]?.value ?? null;
  }

  private set(key: string, value: string): void {
    this.sql.exec('INSERT INTO meta VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  }

  private keyOf(role: Role): string {
    return this.sql.exec<{ key: string }>('SELECT key FROM keys WHERE role = ?', role).one().key;
  }

  /** The same answer for a missing room and a wrong key, so ids cannot be probed. */
  private roleFor(key: string | null): Role {
    if (key && this.exists()) {
      const row = this.sql.exec<{ role: Role }>('SELECT role FROM keys WHERE key = ?', key).toArray()[0];
      if (row) return row.role;
    }
    throw new Refusal(404, 'This link does not open a room. It may have been reset, or the room was deleted.');
  }

  private runs(): RunSummary[] {
    return this.sql.exec<{ summary: string }>('SELECT summary FROM runs ORDER BY number').toArray().map((r) => JSON.parse(r.summary));
  }

  private async run(id: string): Promise<Run> {
    const columns = 'SELECT id, summary, data FROM runs';
    const [row] = (id === 'latest'
      ? this.sql.exec<{ id: string; summary: string; data: ArrayBuffer }>(`${columns} ORDER BY number DESC LIMIT 1`)
      : this.sql.exec<{ id: string; summary: string; data: ArrayBuffer }>(`${columns} WHERE id = ?`, id)).toArray();
    if (!row) throw new Refusal(404, id === 'latest' ? 'Nothing has been run in this room yet.' : 'That run is no longer in the room.');
    const { number, ranBy, startedAt } = JSON.parse(row.summary) as RunSummary;
    return { id: row.id, number, ranBy, startedAt, ...JSON.parse(await gunzip(row.data)) };
  }

  private notes(): Note[] {
    return this.sql.exec<{ data: string }>('SELECT data FROM notes ORDER BY created_at, id').toArray().map((r) => JSON.parse(r.data));
  }

  private addNote(input: Omit<Note, 'id' | 'createdAt'>): Note {
    const { n } = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM notes').one();
    if (n >= MAX_NOTES) throw new Refusal(409, `This room has ${MAX_NOTES} notes, which is the most it can hold. Delete some first.`);
    const note: Note = { id: randomId(10), createdAt: Date.now(), ...input };
    this.sql.exec('INSERT INTO notes VALUES (?, ?, ?)', note.id, note.createdAt, JSON.stringify(note));
    this.send({ type: 'note', note });
    return note;
  }

  private addChange(author: string, why: string, find: string, replace: string): Change {
    const change: Change = { id: randomId(10), author, why, find, replace, status: 'open', decidedBy: null, createdAt: Date.now() };
    this.sql.exec('INSERT INTO changes VALUES (?, ?, ?)', change.id, change.createdAt, JSON.stringify(change));
    this.sql.exec('DELETE FROM changes WHERE id NOT IN (SELECT id FROM changes ORDER BY created_at DESC LIMIT 100)');
    this.send({ type: 'change', change });
    return change;
  }

  private view(role: Role): RoomView {
    return {
      id: this.get('id')!,
      title: this.get('title')!,
      language: this.get('language') as Language,
      practice: this.get('practice'),
      source: this.source(),
      role,
      createdAt: Number(this.get('createdAt')),
      runs: this.runs(),
      notes: this.notes(),
      changes: this.sql.exec<{ data: string }>('SELECT data FROM changes ORDER BY created_at, id').toArray().map((r) => JSON.parse(r.data)),
    };
  }
}

function summarise(run: Run): RunSummary {
  const { id, number, ranBy, startedAt, ending } = run;
  return { id, number, ranBy, startedAt, ending, stepCount: run.steps.length, lastOutput: run.output.at(-1)?.slice(0, 200) ?? null };
}
