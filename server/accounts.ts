import { Hono, type Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Env } from './env';
import { randomId, readJson, Refusal, sha256 } from './http';
import { countToday, countSaves } from './limits';

/**
 * Accounts are optional. Signing in with GitHub only keeps a list of rooms, so
 * they show up on another computer. We ask GitHub for no permissions.
 */

const SESSION = 'cc_session';
const STATE = 'cc_state';
const SESSION_DAYS = 60;

interface User {
  id: string;
  login: string;
  name: string | null;
  avatar: string | null;
}
type App = { Bindings: Env };

async function currentUser(c: Context<App>): Promise<User | null> {
  const token = getCookie(c, SESSION);
  if (!token) return null;
  return c.env.DB.prepare(
    `SELECT u.id, u.login, u.name, u.avatar FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  )
    .bind(await sha256(token), Date.now())
    .first<User>();
}

async function requireUser(c: Context<App>): Promise<User> {
  const user = await currentUser(c);
  if (!user) throw new Refusal(401, 'Sign in first.');
  return user;
}

const cookie = (c: Context<App>, maxAge: number) => ({
  httpOnly: true,
  secure: new URL(c.req.url).protocol === 'https:',
  sameSite: 'Lax' as const,
  path: '/',
  maxAge,
});

export const accounts = new Hono<App>();

accounts.use(async (c, next) => {
  // Cookies are sent along by browsers, so changes must come from our own pages.
  const origin = c.req.header('Origin');
  if (c.req.method !== 'GET' && origin && origin !== new URL(c.req.url).origin) {
    throw new Refusal(403, 'This request came from another site.');
  }
  await next();
});

accounts.get('/auth/github', (c) => {
  if (!c.env.GITHUB_CLIENT_ID || !c.env.GITHUB_CLIENT_SECRET) throw new Refusal(503, 'Sign-in is not set up yet. Rooms work without it.');
  const state = randomId(22);
  setCookie(c, STATE, state, cookie(c, 600));
  const url = new URL('/login/oauth/authorize', c.env.GITHUB_URL ?? 'https://github.com');
  url.searchParams.set('client_id', c.env.GITHUB_CLIENT_ID);
  url.searchParams.set('redirect_uri', new URL('/api/auth/github/callback', c.req.url).href);
  url.searchParams.set('state', state);
  return c.redirect(url.href);
});

accounts.get('/auth/github/callback', async (c) => {
  const { code, state } = c.req.query();
  const expected = getCookie(c, STATE);
  setCookie(c, STATE, '', cookie(c, 0));
  if (!code || !state || state !== expected) return c.redirect('/account?signin=failed');

  const token = await fetch(new URL('/login/oauth/access_token', c.env.GITHUB_URL ?? 'https://github.com'), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: c.env.GITHUB_CLIENT_ID, client_secret: c.env.GITHUB_CLIENT_SECRET, code }),
  }).then((r) => r.json<{ access_token?: string }>());
  if (!token.access_token) return c.redirect('/account?signin=failed');
  const response = await fetch(new URL('/user', c.env.GITHUB_API_URL ?? 'https://api.github.com'), {
    headers: { Authorization: `Bearer ${token.access_token}`, 'User-Agent': 'collabcode', Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) return c.redirect('/account?signin=failed');
  // GitHub's token is dropped here. It was only needed to learn who this is.
  const person = await response.json<{ id: number; login: string; name: string | null; avatar_url: string | null }>();

  const known = await c.env.DB.prepare('SELECT 1 FROM users WHERE github_id = ?').bind(person.id).first();
  if (!known) await countToday(c.env, 'accounts');
  const user = await c.env.DB.prepare(
    `INSERT INTO users (id, github_id, login, name, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (github_id) DO UPDATE SET login = excluded.login, name = excluded.name, avatar = excluded.avatar
     RETURNING id`,
  )
    .bind(randomId(12), person.id, person.login, person.name, person.avatar_url, Date.now())
    .first<{ id: string }>();
  const session = randomId(32);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
    c.env.DB.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await sha256(session), user!.id, Date.now() + SESSION_DAYS * 86_400_000),
  ]);
  setCookie(c, SESSION, session, cookie(c, SESSION_DAYS * 86_400));
  return c.redirect('/rooms');
});

accounts.post('/auth/sign-out', async (c) => {
  const token = getCookie(c, SESSION);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  setCookie(c, SESSION, '', cookie(c, 0));
  return c.body(null, 204);
});

accounts.get('/me', async (c) =>
  c.json({ user: await currentUser(c), signIn: !!(c.env.GITHUB_CLIENT_ID && c.env.GITHUB_CLIENT_SECRET) }),
);

const listRooms = (c: Context<App>, user: User) =>
  c.env.DB.prepare('SELECT room_id AS id, key, role, title, language, opened_at AS openedAt FROM user_rooms WHERE user_id = ? ORDER BY opened_at DESC')
    .bind(user.id)
    .all()
    .then((r) => r.results);

accounts.get('/me/rooms', async (c) => c.json(await listRooms(c, await requireUser(c))));

/** The rooms a browser has opened since it last saved them here. */
accounts.put('/me/rooms', async (c) => {
  const user = await requireUser(c);
  const { rooms } = await readJson(c.req.raw, z.object({
    rooms: z.array(z.object({
      id: z.string().regex(/^\w{10}$/),
      key: z.string().min(10).max(64),
      role: z.enum(['owner', 'edit', 'watch']),
      title: z.string().max(80),
      language: z.enum(['javascript', 'python']),
      openedAt: z.number().int().min(0),
    })).min(1).max(100),
  }));
  await countSaves(c.env, user.id, rooms.length);
  // The owner's link stays, because it can't be reset. Any other link gives way to the one that worked last.
  const keep = "excluded.role <> 'owner' AND (user_rooms.role = 'owner' OR excluded.opened_at < user_rooms.opened_at)";
  const older = 'excluded.opened_at < user_rooms.opened_at';
  const save = c.env.DB.prepare(
    `INSERT INTO user_rooms (user_id, room_id, key, role, title, language, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, room_id) DO UPDATE SET
       key = CASE WHEN ${keep} THEN user_rooms.key ELSE excluded.key END,
       role = CASE WHEN ${keep} THEN user_rooms.role ELSE excluded.role END,
       title = CASE WHEN ${older} THEN user_rooms.title ELSE excluded.title END,
       language = CASE WHEN ${older} THEN user_rooms.language ELSE excluded.language END,
       opened_at = max(user_rooms.opened_at, excluded.opened_at)`,
  );
  const now = Date.now();
  await c.env.DB.batch([
    ...rooms.map((r) => save.bind(user.id, r.id, r.key, r.role, r.title, r.language, Math.min(r.openedAt, now))),
    c.env.DB.prepare(
      `DELETE FROM user_rooms WHERE user_id = ?1 AND room_id NOT IN
        (SELECT room_id FROM user_rooms WHERE user_id = ?1 ORDER BY opened_at DESC LIMIT 300)`,
    ).bind(user.id),
  ]);
  return c.body(null, 204);
});

accounts.delete('/me/rooms/:id', async (c) => {
  const user = await requireUser(c);
  await c.env.DB.prepare('DELETE FROM user_rooms WHERE user_id = ? AND room_id = ?').bind(user.id, c.req.param('id')).run();
  return c.body(null, 204);
});

accounts.get('/me/export', async (c) => {
  const user = await requireUser(c);
  c.header('Content-Disposition', 'attachment; filename="collabcode-account.json"');
  return c.json({ user, rooms: await listRooms(c, user) });
});

accounts.delete('/me', async (c) => {
  const user = await requireUser(c);
  await c.env.DB.batch(
    ['DELETE FROM user_rooms WHERE user_id = ?', 'DELETE FROM sessions WHERE user_id = ?', 'DELETE FROM users WHERE id = ?'].map((q) =>
      c.env.DB.prepare(q).bind(user.id),
    ),
  );
  setCookie(c, SESSION, '', cookie(c, 0));
  return c.body(null, 204);
});
