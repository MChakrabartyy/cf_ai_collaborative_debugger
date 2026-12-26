import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { PRACTICE, practiceBySlug } from '../shared/practice';
import { MAX_SOURCE_LENGTH } from '../shared/trace';
import { accounts } from './accounts';
import type { Env } from './env';
import { onError, readJson, Refusal } from './http';
import { mcp } from './mcp';
import { callerOf, forgetOldCounts, slowDown } from './limits';
import { createRoom } from './rooms';

export { RoomObject } from './room';

const app = new Hono<{ Bindings: Env }>();
app.onError(onError);
app.notFound((c) => c.json({ error: 'There is nothing at this address.' }, 404));

// Before anything else, so a flood of bad keys never reaches a room or the database.
app.use(async (c, next) => {
  await slowDown(c.env.REQUEST_LIMIT, callerOf(c.req.raw));
  await next();
});
app.use('/api/*', async (c, next) => {
  await next();
  if (c.res.status !== 101) c.header('X-Content-Type-Options', 'nosniff');
});
// Open to other sites. These answer to a room key, never to a cookie.
const open = cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'] });
for (const path of ['/api/rooms', '/api/rooms/*', '/api/replays/*', '/api/practice', '/api/practice/*', '/api/health']) {
  app.use(path, async (c, next) => (c.req.header('Upgrade') === 'websocket' ? next() : open(c, next)));
}

app.post('/api/rooms', async (c) => {
  const body = await readJson(c.req.raw, z.object({
    title: z.string().trim().min(1).max(80).optional(),
    language: z.enum(['javascript', 'python']).default('javascript'),
    source: z.string().max(MAX_SOURCE_LENGTH).default(''),
    practice: z.string().optional(),
  }));
  const bug = body.practice ? practiceBySlug(body.practice) : undefined;
  if (body.practice && !bug) throw new Refusal(404, 'There is no such practice bug.');
  const seed = bug
    ? { title: bug.title, language: bug.language, source: bug.source, practice: bug.slug }
    : { title: body.title ?? 'Untitled room', language: body.language, source: body.source, practice: null };
  return c.json(await createRoom(c.env, callerOf(c.req.raw), seed), 201);
});

const toRoom = async (c: { env: Env; req: { raw: Request; param(name: 'id'): string } }) => {
  if (!/^\w{10}$/.test(c.req.param('id'))) throw new Refusal(404, 'This link does not open a room. It may have been reset, or the room was deleted.');
  if (new URL(c.req.raw.url).pathname.endsWith('/explain')) await slowDown(c.env.ASK_LIMIT, callerOf(c.req.raw));
  const response = await c.env.ROOMS.getByName(c.req.param('id')).fetch(c.req.raw);
  // Copied so that the shared headers above can be added to it.
  return response.status === 101 ? response : new Response(response.body, response);
};
app.all('/api/rooms/:id', toRoom);
app.all('/api/rooms/:id/*', toRoom);

app.get('/api/replays/:id', async (c) => {
  const row = await c.env.DB.prepare('SELECT data FROM replays WHERE id = ?').bind(c.req.param('id')).first<{ data: string }>();
  if (!row) throw new Refusal(404, 'This replay does not exist. The person who shared it may have deleted it.');
  c.header('Content-Type', 'application/json');
  return c.body(row.data);
});

app.get('/api/practice', (c) =>
  c.json(PRACTICE.map(({ slug, title, language, level, symptom }) => ({ slug, title, language, level, symptom }))),
);
app.get('/api/practice/:slug', (c) => {
  const bug = practiceBySlug(c.req.param('slug'));
  if (!bug) throw new Refusal(404, 'There is no such practice bug.');
  const { answer, fixed, ...question } = bug;
  return c.json(c.req.query('answer') === 'yes' ? bug : question);
});

app.get('/api/health', async (c) => {
  const timed = async (work: () => Promise<unknown>) => {
    const start = Date.now();
    try {
      await work();
      return { ok: true, ms: Date.now() - start };
    } catch (error) {
      console.error(error);
      return { ok: false, ms: Date.now() - start };
    }
  };
  const [database, rooms] = await Promise.all([
    timed(() => c.env.DB.prepare('SELECT 1').first()),
    timed(() => c.env.ROOMS.getByName('health').ping()),
  ]);
  const ok = database.ok && rooms.ok;
  return c.json({ ok, database, rooms, assistant: { on: !!c.env.AI }, checkedAt: Date.now() }, ok ? 200 : 503);
});

app.all('/mcp', (c) => mcp(c.req.raw, c.env, c.executionCtx as ExecutionContext));
app.route('/api', accounts);

export default {
  fetch: app.fetch,
  scheduled: async (_, env) => void (await forgetOldCounts(env)),
} satisfies ExportedHandler<Env>;
