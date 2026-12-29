import * as encoding from 'lib0/encoding';
import { BYTES, visitorOf } from '../server/limits';
import { network } from '../server/network';
import { readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import type { Change, CreatedRoom, LiveEvent, Note, Replay, RoomView, RunSummary } from '../shared/api';
import { practiceBySlug } from '../shared/practice';
import type { Run } from '../shared/trace';
import { LiveRoom } from '../web/live';
import { startServer } from './server';
import { WebSocket as Socket } from 'ws';
import * as sync from 'y-protocols/sync';
import * as Y from 'yjs';

let server: Awaited<ReturnType<typeof startServer>>;
let github: Server;
beforeAll(async () => {
  // Stands in for GitHub's two sign-in addresses.
  github = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/login/oauth/access_token') res.end(JSON.stringify({ access_token: 'from-github' }));
    else if (req.url === '/user' && req.headers.authorization === 'Bearer from-github') {
      res.end(JSON.stringify({ id: 7, login: 'ana', name: 'Ana', avatar_url: null }));
    } else res.writeHead(404).end('{}');
  }).listen(8898);
  server = await startServer(8797, {
    GITHUB_CLIENT_ID: 'test-id',
    GITHUB_CLIENT_SECRET: 'test-only',
    GITHUB_URL: 'http://localhost:8898',
    GITHUB_API_URL: 'http://localhost:8898',
  });
}, 90_000);
afterAll(() => {
  server?.stop();
  github?.close();
});

// Each test is a visitor of its own, so that together they do not reach the limit for one.
let visitor = 0;
beforeEach(() => void visitor++);
async function api<T>(path: string, { key, method, body, from }: { key?: string; method?: string; body?: unknown; from?: string } = {}) {
  const response = await fetch(server.url + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), 'CF-Connecting-IP': from ?? `198.51.100.${visitor}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, data: (text ? JSON.parse(text) : null) as T & { error?: string } };
}
const make = async (body: object = {}) => (await api<CreatedRoom>('/api/rooms', { body })).data;
const live = (room: CreatedRoom, key = room.editKey, events: LiveEvent[] = []) =>
  new LiveRoom(`${server.url.replace('http', 'ws')}/api/rooms/${room.id}/live`, key, (e) => events.push(e));
async function until(what: () => unknown, ms = 5000) {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const cart = practiceBySlug('cart-total')!;
const runIn = async (room: CreatedRoom, source = cart.source) =>
  (await api<RunSummary>(`/api/rooms/${room.id}/runs`, { key: room.editKey, body: { by: 'Noor', ...(await recordJavaScript(source)) } })).data;

describe('rooms', () => {
  it('opens with the key and says nothing without it', async () => {
    const room = await make({ practice: 'cart-total' });
    const { data } = await api<RoomView>(`/api/rooms/${room.id}`, { key: room.watchKey });
    expect(data).toMatchObject({ title: cart.title, language: 'javascript', source: cart.source, role: 'watch', runs: [] });
    const wrongKey = await api(`/api/rooms/${room.id}`, { key: 'wrong' });
    const noRoom = await api('/api/rooms/abcdefghij', { key: room.watchKey });
    expect(wrongKey.status).toBe(404);
    expect(wrongKey).toEqual(noRoom);
    expect((await api(`/api/rooms/${room.id}`)).status).toBe(404);
  });

  it('merges typing from two people, including while one is offline', async () => {
    const room = await make({ source: 'middle' });
    const [a, b] = [live(room), live(room)];
    await until(() => a.synced && b.synced);
    a.disconnect();
    await until(() => a.status === 'offline', 2000);
    a.text.insert(0, 'offline ');
    b.text.insert(6, ' online');
    a.connect();
    await until(() => a.text.toString() === 'offline middle online' && b.text.toString() === a.text.toString());
    await until(() => a.saved, 3000);
    a.close();
    b.close();
    const { data } = await api<RoomView>(`/api/rooms/${room.id}`, { key: room.watchKey });
    expect(data.source).toBe('offline middle online');
  });

  it('stays open when the whole text is replaced again and again', async () => {
    const room = await make();
    const a = live(room);
    await until(() => a.synced);
    let drops = 0;
    a.subscribe(() => void (a.status === 'offline' && drops++));
    // 2.4 MB of history for a text that never passes 40 KB.
    for (let i = 0; i < 60; i++) {
      a.doc.transact(() => {
        a.text.delete(0, a.text.length);
        a.text.insert(0, String.fromCharCode(97 + (i % 26)).repeat(40_000));
      });
      if (i % 10 === 9) await until(() => a.saved);
    }
    await until(() => a.saved);
    expect(drops).toBe(0);
    a.doc.transact(() => {
      a.text.delete(0, a.text.length);
      a.text.insert(0, 'short again');
    });
    await until(() => a.saved);
    a.close();
    expect((await api<RoomView>(`/api/rooms/${room.id}`, { key: room.watchKey })).data.source).toBe('short again');
  });

  it('shows who is here and removes them when they leave', async () => {
    const room = await make();
    const [a, b] = [live(room), live(room, room.watchKey)];
    const state = (name: string) => ({ user: { name, color: '#112233', colorLight: '#11223333' }, runId: null, step: 0 });
    a.who.setLocalState(state('Ana'));
    b.who.setLocalState(state('Ben'));
    await until(() => a.who.getStates().size === 2 && b.who.getStates().size === 2);
    b.close();
    await until(() => a.who.getStates().size === 1);
    a.close();
  });

  it('ignores typing on a watch-only link', async () => {
    const room = await make({ source: 'safe' });
    const [watcher, editor] = [live(room, room.watchKey), live(room)];
    await until(() => watcher.synced && editor.synced);
    watcher.text.insert(0, 'not ');
    editor.text.insert(4, '!');
    await until(() => watcher.text.toString() === 'not safe!');
    expect(editor.text.toString()).toBe('safe!');
    watcher.close();
    editor.close();
    for (const [path, method, body] of [
      ['', 'PATCH', { title: 'x' }],
      ['', 'DELETE', undefined],
      ['/links', 'GET', undefined],
      ['/runs', 'POST', {}],
      ['/notes', 'POST', {}],
      ['/changes', 'POST', {}],
    ] as const) {
      expect((await api(`/api/rooms/${room.id}${path}`, { key: room.watchKey, method, body })).status).toBe(403);
    }
  });

  it('resets a link and cuts off whoever used the old one', async () => {
    const room = await make();
    const events: LiveEvent[] = [];
    const editor = live(room, room.editKey, events);
    await until(() => editor.synced);
    expect((await api(`/api/rooms/${room.id}/links/edit/reset`, { key: room.editKey, method: 'POST' })).status).toBe(403);
    const { data } = await api<{ edit: string }>(`/api/rooms/${room.id}/links/edit/reset`, { key: room.ownerKey, method: 'POST' });
    await until(() => editor.status === 'offline');
    expect(events).toContainEqual({ type: 'gone', reason: 'link-reset' });
    expect((await api(`/api/rooms/${room.id}`, { key: room.editKey })).status).toBe(404);
    expect((await api(`/api/rooms/${room.id}`, { key: data.edit })).status).toBe(200);
    editor.close();
  });
});

describe('runs, notes, changes and replays', () => {
  it('goes from a bug to an accepted fix', async () => {
    const room = await make({ practice: 'cart-total' });
    const events: LiveEvent[] = [];
    const other = live(room, room.watchKey, events);
    await until(() => other.synced);

    const run = await runIn(room);
    expect(run).toMatchObject({ number: 1, ranBy: 'Noor', lastOutput: '122835' });
    const note = await api<Note>(`/api/rooms/${room.id}/notes`, { key: room.editKey, body: { by: 'Theo', text: 'Quotes!', runId: run.id, step: 3 } });
    expect(note.status).toBe(201);
    const tooFar = await api(`/api/rooms/${room.id}/notes`, { key: room.editKey, body: { by: 'Theo', text: 'x', runId: run.id, step: 9999 } });
    expect(tooFar.status).toBe(400);

    const suggest = (find: string) => api<Change>(`/api/rooms/${room.id}/changes`, { key: room.editKey, body: { by: 'Theo', why: 'Make it a number', find, replace: 'Number(item.price)' } });
    expect((await suggest('not there')).status).toBe(409);
    expect((await suggest('item')).status).toBe(409);
    const first = (await suggest('item.price')).data;
    const second = (await suggest('item.price')).data;
    expect(other.text.toString()).toBe(cart.source);
    const decide = (id: string) => api<Change>(`/api/rooms/${room.id}/changes/${id}`, { key: room.editKey, body: { by: 'Noor', decision: 'accept' } });
    expect((await decide(first.id)).data).toMatchObject({ status: 'accepted', decidedBy: 'Noor' });
    await until(() => other.text.toString() === cart.fixed);
    expect((await decide(first.id)).status).toBe(409);
    expect((await decide(second.id)).data.status).toBe('accepted'); // item.price is still there once
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['run', 'note', 'change', 'saved']));

    const shared = await api<{ id: string }>(`/api/rooms/${room.id}/runs/${run.id}/replay`, { key: room.editKey, method: 'POST' });
    const replay = (await api<Replay>(`/api/replays/${shared.data.id}`)).data;
    expect(replay.run.steps.length).toBe(run.stepCount);
    expect(replay.notes.map((n) => n.text)).toEqual(['Quotes!']);
    expect(JSON.stringify(replay)).not.toContain(room.editKey);

    expect((await api(`/api/rooms/${room.id}`, { key: room.ownerKey, method: 'DELETE' })).status).toBe(204);
    await until(() => other.status === 'offline');
    expect((await api(`/api/replays/${shared.data.id}`)).status).toBe(404);
    expect((await api(`/api/rooms/${room.id}`, { key: room.ownerKey })).status).toBe(404);
    other.close();
  });

  it('saves a run of a function with a very long name', async () => {
    const long = 'f'.repeat(300);
    const recording = await recordJavaScript(`const x = { ${long}() { return h(); } };\nfunction h() { return 1; }\nfunction ${long}() {}\nx.${long}();`);
    expect(recording.ending).toEqual({ kind: 'finished' });
    const room = await make();
    expect((await api(`/api/rooms/${room.id}/runs`, { key: room.editKey, body: { by: 'Noor', ...recording } })).status).toBe(201);
  });

  it('refuses broken or oversized requests with a useful message', async () => {
    const room = await make();
    const send = (body: unknown) => api(`/api/rooms/${room.id}/runs`, { key: room.editKey, body });
    expect((await send({ by: 'A' })).status).toBe(400);
    const talk = await recordJavaScript('console.log(1);\nconsole.log(2);');
    const printing = (...printed: number[]) => ({ ...talk, by: 'A', steps: talk.steps.map((s, i) => ({ ...s, printed: printed[i] })) });
    expect((await send(printing(2, 1))).status).toBe(400);
    expect((await send(printing(1, 3))).status).toBe(400);
    const failed = { ...(await recordJavaScript('x()')), by: 'A' };
    expect((await send({ ...failed, ending: { kind: 'error', message: 'x', line: 0 } })).status).toBe(400);
    // The server answers before it has read everything, and may hang up while this is still sending.
    const cut = () => ({ status: 'cut off' });
    expect([413, 'cut off']).toContain((await send({ by: 'A', output: ['x'.repeat(2_000_000)] }).catch(cut)).status);
    // Without a length up front, reading stops soon after the limit.
    for (const path of ['/api/rooms', '/mcp']) {
      let sent = 0;
      const body = new ReadableStream<Uint8Array>({
        async pull(to) {
          await new Promise((r) => setTimeout(r, 5));
          if (++sent > 400) return to.close();
          to.enqueue(new Uint8Array(64_000).fill(32));
        },
      });
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
      const status = await fetch(server.url + path, { method: 'POST', body, headers, duplex: 'half' } as RequestInit).then((r) => r.status, () => 'cut off');
      expect([413, 'cut off']).toContain(status);
      expect(sent).toBeLessThan(200);
    }
    const note = await api(`/api/rooms/${room.id}/notes`, { key: room.editKey, body: { by: 'A', text: ' ' } });
    expect(note.data.error).toContain('Write something first.');
    const ask = await api(`/api/rooms/${room.id}/runs/latest`, { key: room.editKey });
    expect(ask.data.error).toBe('Nothing has been run in this room yet.');
  });
});

describe('accounts', () => {
  it('signs in, keeps rooms, exports and deletes', async () => {
    const go = (path: string, cookie = '', init: RequestInit = {}) =>
      fetch(server.url + path, { redirect: 'manual', ...init, headers: { ...init.headers, Cookie: cookie } });
    const start = await go('/api/auth/github');
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    const stateCookie = start.headers.getSetCookie()[0]!.split(';')[0]!;
    expect((await go(`/api/auth/github/callback?code=x&state=other`, stateCookie)).headers.get('Location')).toBe('/account?signin=failed');
    const back = await go(`/api/auth/github/callback?code=x&state=${state}`, stateCookie);
    const set = back.headers.getSetCookie().find((c) => c.startsWith('cc_session='))!;
    expect(set).toMatch(/HttpOnly.*SameSite=Lax/i);
    const session = set.split(';')[0]!;

    expect(await (await go('/api/me', session)).json()).toMatchObject({ user: { login: 'ana' }, signIn: true });
    const now = Date.now();
    const room = { id: 'abcdefghij', key: 'k'.repeat(22), role: 'edit', title: 'Mine', language: 'python', openedAt: now - 9_000 };
    const put = (rooms: object[], origin?: string) => go('/api/me/rooms', session, { method: 'PUT', body: JSON.stringify({ rooms }), headers: origin ? { Origin: origin } : {} });
    const list = async () => (await go('/api/me/rooms', session)).json();
    expect((await put([room], 'https://elsewhere.example')).status).toBe(403);
    expect((await put([room, { ...room, id: 'klmnopqrst', openedAt: now + 9e9 }])).status).toBe(204);
    const [future] = (await list()) as { openedAt: number }[];
    expect(future!.openedAt).toBeLessThan(now + 60_000);
    expect((await go('/api/me/rooms/klmnopqrst', session, { method: 'DELETE' })).status).toBe(204);
    // An older visit changes nothing, a newer one replaces the link, and an owner's link always stays.
    await put([{ ...room, key: 'x'.repeat(22), openedAt: now - 10_000 }]);
    expect(await list()).toMatchObject([{ key: room.key, role: 'edit' }]);
    await put([{ ...room, key: 'w'.repeat(22), role: 'watch', openedAt: now - 8_000 }]);
    expect(await list()).toMatchObject([{ key: 'w'.repeat(22), role: 'watch' }]);
    await put([{ ...room, key: 'o'.repeat(22), role: 'owner', openedAt: now - 9_500 }]);
    await put([{ ...room, openedAt: now - 7_000 }]);
    expect(await list()).toMatchObject([{ key: 'o'.repeat(22), role: 'owner', openedAt: now - 7_000 }]);
    const many = Array.from({ length: 100 }, () => room);
    const saves = [];
    for (let i = 0; i < 5; i++) saves.push((await put(many)).status);
    expect(saves).toEqual([204, 204, 204, 204, 429]);
    expect(await (await go('/api/me/export', session)).json()).toMatchObject({ rooms: [{ id: 'abcdefghij', title: 'Mine' }] });
    expect((await go('/api/me/rooms')).status).toBe(401);
    expect((await go('/api/me', session, { method: 'DELETE' })).status).toBe(204);
    expect(await (await go('/api/me', session)).json()).toMatchObject({ user: null });
  });
});

describe('MCP', () => {
  it('lets a real client use every tool, within what the link allows', async () => {
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`)));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'add_note', 'find_change', 'get_practice_bug', 'list_practice_bugs', 'open_room', 'propose_change', 'read_room', 'read_steps',
    ]);
    const use = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      return { text: (result.content as { text: string }[])[0]!.text, failed: !!result.isError };
    };

    expect((await use('list_practice_bugs')).text).toContain('cart-total');
    expect((await use('get_practice_bug', { slug: 'cart-total' })).text).not.toContain('Answer');
    expect((await use('get_practice_bug', { slug: 'cart-total', with_answer: true })).text).toContain('Answer: line 4');

    const opened = (await use('open_room', { practice: 'cart-total' })).text;
    const [edit, watch] = [...opened.matchAll(/http\S+/g)].map((m) => m[0]) as [string, string];
    const [, id, editKey] = edit.match(/\/r\/(\w+)#k=(\w+)/)!;
    expect((await use('read_steps', { link: edit })).text).toBe('Nothing has been run in this room yet.');
    await runIn({ id, editKey } as CreatedRoom);

    const steps = (await use('read_steps', { link: watch, from: 1, count: 5 })).text;
    expect(steps).toContain('sum was the number 12 and became the text "1228"');
    expect(steps).toContain('Read on from 6.');
    expect((await use('find_change', { link: watch, name: 'sum' })).text).toContain('12 (number) became "1228" (text)');
    expect((await use('add_note', { link: watch, step: 1, text: 'hi' }))).toEqual({ text: 'This link can only watch.', failed: true });
    expect((await use('add_note', { link: edit, step: 6, text: 'The price is text here.', author: 'Claude' })).text).toContain('Pinned to step 6');
    expect((await use('propose_change', { link: edit, find: 'item.price', replace: 'Number(item.price)', why: 'Make it a number' })).text).toContain('has not changed');
    const room = (await use('read_room', { link: watch })).text;
    expect(room).toContain('sum = sum + item.price;');
    expect(room).toContain('Claude on step 6');
    expect(room).toContain('Assistant (open): Make it a number');
    expect((await use('read_room', { link: 'https://example.com' })).failed).toBe(true);
    await client.close();
  });
});

describe('protection', () => {
  it('counts one IPv6 network as one visitor', () => {
    expect(network('2001:db8:1:2:aaaa::1')).toBe(network('2001:0db8:1:2:bbbb:1:2:3'));
    expect(network('2001:db8:1:3::1')).not.toBe(network('2001:db8:1:2::1'));
    expect(network('2001:db8::1')).toBe('2001:db8:0:0');
    expect([network('::1'), network('203.0.113.7')]).toEqual(['0:0:0:0', '203.0.113.7']);
  });
  it('keeps places for editors when watchers fill a room', async () => {
    const room = await make();
    const watchers = Array.from({ length: 30 }, () => live(room, room.watchKey));
    await until(() => watchers.filter((w) => w.synced).length === 25);
    const editor = live(room);
    await until(() => editor.synced);
    expect(watchers.filter((w) => w.synced).length).toBe(25);
    for (const w of [...watchers, editor]) w.close();
  });
  it('passes on what many editors send in a few messages, and lets the owner into a full room', async () => {
    const room = await make();
    const editors = Array.from({ length: 40 }, () => live(room, room.editKey));
    await until(() => editors.every((e) => e.synced));
    let heard = 0;
    const listener = editors[0]!;
    listener.doc.on('update', (_: Uint8Array, from: unknown) => (heard += Number(from !== null)));
    listener.who.on('update', () => heard++);
    const began = Date.now();
    for (let i = 0; i < 40; i++) {
      for (const e of editors.slice(1, 11)) {
        e.text.insert(0, 'x');
        e.who.setLocalStateField('step', i);
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    await until(() => editors.every((e) => e.text.length === 400));
    // 400 edits and 400 moves were made. Two messages can go out each 50 ms.
    expect(heard).toBeLessThanOrEqual(((Date.now() - began) / 50 + 2) * 2);
    const [late, owner] = [live(room, room.editKey), live(room, room.ownerKey)];
    await until(() => owner.synced);
    expect(late.synced).toBe(false);
    for (const e of [...editors, late, owner]) e.close();
  });
  it('passes on what a watcher says only about themselves', async () => {
    const room = await make();
    const editor = live(room);
    await until(() => editor.synced);
    const tab = 'watcher-tab-12345';
    const open = (client: number, name = tab) =>
      new Promise<WebSocket | null>((ok) => {
        const s = new WebSocket(`${server.url.replace('http', 'ws')}/api/rooms/${room.id}/live?client=${client}&tab=${name}`, ['collabcode', room.watchKey]);
        s.onopen = () => ok(s);
        s.onerror = () => ok(null);
      });
    expect(await open(editor.doc.clientID)).toBeNull();
    const watcher = (await open(77))!;
    const say = (people: [number, unknown][], extra = 0, from = watcher, clock = 1) => {
      const update = encoding.createEncoder();
      encoding.writeVarUint(update, people.length);
      for (const [client, state] of people) {
        encoding.writeVarUint(update, client);
        encoding.writeVarUint(update, clock);
        encoding.writeVarString(update, JSON.stringify(state));
      }
      const out = encoding.createEncoder();
      encoding.writeVarUint(out, 1);
      encoding.writeVarUint8Array(out, encoding.toUint8Array(update));
      if (extra) encoding.writeVarUint(out, extra);
      from.send(encoding.toUint8Array(out));
    };
    const me = (name = 'W', color = '#112233') => ({ user: { name, color, colorLight: '#11223333' }, runId: null, step: 0 });
    say([[78, me()]]);
    say([[77, me()], [78, me()]]);
    say([[77, me('x'.repeat(5_000))]]);
    say([[77, me('W', 'red;background:url(x)')]]);
    say([[77, { ...me(), more: 'x' }]]);
    say([[77, me('extra')]], 5);
    say([[77, me('Real')]]);
    await until(() => editor.who.getStates().has(77));
    expect(editor.who.getStates().get(77)).toMatchObject({ user: { name: 'Real' } });
    expect(editor.who.getStates().has(78)).toBe(false);

    // The same tab may come back, and the others keep seeing it.
    const again = (await open(77))!;
    await until(() => watcher.readyState === WebSocket.CLOSED);
    expect(editor.who.getStates().has(77)).toBe(true);
    let closed = 0;
    again.onclose = (e) => (closed = e.code);
    for (let i = 0; i < 300; i++) again.send(new Uint8Array([1, 0]));
    await until(() => closed === 1008);
    await until(() => !editor.who.getStates().has(77));

    // Watchers who move without pause reach the others about once a second, all in one message.
    const listener = (await open(90))!;
    listener.binaryType = 'arraybuffer';
    const crowd = await Promise.all([91, 92, 93].map(async (n) => ({ n, s: (await open(n))! })));
    let heard = 0;
    listener.onmessage = (e) => (heard += Number(typeof e.data !== 'string' && new Uint8Array(e.data)[0] === 1));
    for (let i = 0; i < 25; i++) {
      for (const { n, s } of crowd) say([[n, { ...me(), step: i }]], 0, s, i + 1);
      await new Promise((r) => setTimeout(r, 60));
    }
    await until(() => [91, 92, 93].every((n) => editor.who.getStates().get(n)?.step === 24));
    expect(heard).toBeLessThanOrEqual(5);
    for (const { s } of [...crowd, { s: listener }]) s.close();

    // A page asks for the whole text once and sends no text of its own except a ping.
    const ends = async (client: number, frames: (string | Uint8Array<ArrayBuffer>)[]) => {
      const s = (await open(client))!;
      let code = 0;
      let pongs = 0;
      s.onclose = (e) => (code = e.code);
      s.onmessage = (e) => (pongs += Number(e.data === 'pong'));
      for (const f of frames) s.send(f);
      await until(() => code > 0 || pongs === frames.length);
      s.close();
      return code;
    };
    const whole = new Uint8Array([0, 0, 1, 0]);
    expect(await ends(80, ['ping', 'ping'])).toBe(0);
    expect(await ends(81, ['x'])).toBe(1003);
    expect(await ends(82, [whole, whole])).toBe(1008);
    editor.close();
  });
  it('leaves no replay behind when a room is deleted while one is saved', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      // Another visitor each time, because these replays are large enough to reach the limit for one.
      const from = `192.0.2.${100 + i}`;
      const room = (await api<CreatedRoom>('/api/rooms', { body: { title: `Deleted ${i}` }, from })).data;
      // A large run takes longer to save, which leaves more time to delete the room.
      const run = await runIn(room, `const text = "x".repeat(1900); for (let i = 0; i < 350; i++) console.log(text)`);
      const share = api<{ id: string }>(`/api/rooms/${room.id}/runs/${run.id}/replay`, { key: room.editKey, method: 'POST', from });
      await new Promise((r) => setTimeout(r, i * 2));
      const gone = await api(`/api/rooms/${room.id}`, { key: room.ownerKey, method: 'DELETE' });
      expect(gone.status).toBe(204);
      const { status, data } = await share;
      expect([201, 404]).toContain(status);
      if (status === 201) ids.push(data.id);
    }
    for (const id of ids) expect((await api(`/api/replays/${id}`)).status).toBe(404);
    const folder = join(server.state, 'v3/d1/miniflare-D1DatabaseObject');
    const left = readdirSync(folder).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite').flatMap((f) =>
      new DatabaseSync(join(folder, f), { readOnly: true }).prepare("SELECT id FROM replays WHERE data LIKE '%\"title\":\"Deleted %'").all(),
    );
    expect(left).toEqual([]);
  });
  it('gives one visitor only part of the replays for a day', async () => {
    const answers: number[] = [];
    for (let n = 0; n < 2; n++) {
      const room = await make();
      const run = await runIn(room);
      for (let i = 0; i < 20; i++) answers.push((await api(`/api/rooms/${room.id}/runs/${run.id}/replay`, { key: room.editKey, method: 'POST' })).status);
    }
    expect(answers.filter((s) => s < 300).length).toBeLessThanOrEqual(30);
    expect(answers.at(-1)).toBe(429);
  });
  it('counts what an assistant stores for the person who uses it, and still lets an owner reset a link', async () => {
    const from = '192.0.2.78';
    const mine = async (change?: number) => {
      const folder = join(server.state, 'v3/d1/miniflare-D1DatabaseObject');
      const [file] = readdirSync(folder).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
      const db = new DatabaseSync(join(folder, file!));
      const what = `bytes in rooms ${await visitorOf(from)}`;
      if (change) db.prepare('UPDATE daily SET uses = ? WHERE what = ?').run(change, what);
      const uses = Number(db.prepare('SELECT uses FROM daily WHERE what = ?').get(what)?.uses ?? 0);
      db.close();
      return uses;
    };
    const room = (await api<CreatedRoom>('/api/rooms', { body: {}, from: '192.0.2.79' })).data;
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`), { requestInit: { headers: { 'CF-Connecting-IP': from } } }));
    const run = (await api<RunSummary>(`/api/rooms/${room.id}/runs`, { key: room.editKey, from: '192.0.2.79', body: { by: 'A', ...(await recordJavaScript('1')) } })).data;
    const link = `${server.url}/r/${room.id}#k=${room.editKey}`;
    const add = () => client.callTool({ name: 'add_note', arguments: { link, run: run.id, step: 1, author: 'Bot', text: 'n'.repeat(1_900) } });
    for (let i = 0; i < 60; i++) expect(await add()).not.toHaveProperty('isError');
    expect(await mine()).toBeGreaterThan(0);

    await mine(BYTES.rooms.visitor);
    let refused = false;
    for (let i = 0; i < 80 && !refused; i++) refused = !!(await add()).isError;
    expect(refused).toBe(true);
    expect((await api(`/api/rooms/${room.id}/links/edit/reset`, { key: room.ownerKey, method: 'POST', from })).status).toBe(200);
    await client.close();
  });
  it('does not keep typing that there is no space for', async () => {
    const from = '192.0.2.80';
    const room = (await api<CreatedRoom>('/api/rooms', { body: { source: 'start' }, from: '192.0.2.81' })).data;
    const folder = join(server.state, 'v3/d1/miniflare-D1DatabaseObject');
    const [file] = readdirSync(folder).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
    const db = new DatabaseSync(join(folder, file!));
    const day = new Date().toISOString().slice(0, 10);
    db.prepare('INSERT INTO daily VALUES (?, ?, ?)').run(day, `bytes in rooms ${await visitorOf(from)}`, BYTES.rooms.visitor);
    db.close();

    const url = `${server.url.replace('http', 'ws')}/api/rooms/${room.id}/live?client=7&tab=${'t'.repeat(20)}`;
    const socket = new Socket(url, ['collabcode', room.editKey], { headers: { 'CF-Connecting-IP': from } });
    const closed = new Promise<number>((done) => socket.on('close', (code) => done(code)));
    await new Promise((done) => socket.on('open', done));
    const doc = new Y.Doc();
    doc.getText('code').insert(0, 'x'.repeat(200_000));
    const message = encoding.createEncoder();
    encoding.writeVarUint(message, 0);
    sync.writeUpdate(message, Y.encodeStateAsUpdate(doc));
    socket.send(encoding.toUint8Array(message));
    await new Promise((r) => setTimeout(r, 2_000)); // Typing is stored once a second.
    expect(await api(`/api/rooms/${room.id}`, { key: room.watchKey })).toMatchObject({ status: 200, data: { source: 'start' } });
    expect(await closed).toBe(1009);
  });
  it('counts the space that runs take, and gives it back with the room', async () => {
    const kept = () => {
      const folder = join(server.state, 'v3/d1/miniflare-D1DatabaseObject');
      const [file] = readdirSync(folder).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
      const row = new DatabaseSync(join(folder, file!), { readOnly: true }).prepare("SELECT uses FROM daily WHERE day = 'always' AND what = 'bytes in rooms'").get();
      return Number(row?.uses ?? 0);
    };
    const from = '192.0.2.77';
    const before = kept();
    const room = (await api<CreatedRoom>('/api/rooms', { body: {}, from })).data;
    const empty = kept() - before;
    expect(empty).toBe(128 * 1024);
    // Noise does not get smaller when it is packed.
    const noise = () => Array.from({ length: 1_200 }, () => crypto.randomUUID() + crypto.randomUUID()).join('');
    const run = { ...(await recordJavaScript('1')), by: 'A' };
    const answers: number[] = [];
    for (let i = 0; i < 6; i++) {
      const output = Array.from({ length: 15 }, noise);
      const sent = await api<RunSummary>(`/api/rooms/${room.id}/runs`, { key: room.editKey, from, body: { ...run, output } });
      answers.push(sent.status);
      if (i === 0) expect((await api<Run>(`/api/rooms/${room.id}/runs/${sent.data.id}`, { key: room.watchKey, from })).data.output).toEqual(output);
    }
    expect(answers).toEqual(answers.map(() => 201));
    expect(kept() - before).toBeGreaterThan(3_000_000);
    await api(`/api/rooms/${room.id}`, { key: room.ownerKey, method: 'DELETE', from });
    expect(kept()).toBe(before);
  });
  it('slows down one visitor who makes many rooms', async () => {
    const answers = await Promise.all(Array.from({ length: 30 }, () => api('/api/rooms', { body: {} })));
    const refused = answers.filter((a) => a.status === 429);
    expect(refused.length).toBeGreaterThan(5);
    expect(refused[0]!.data.error).toContain('Wait a moment');
    expect((await api('/api/rooms', { body: {}, from: '192.0.2.8' })).status).toBe(201);
  });
  it('slows down a flood of wrong keys before it reaches a room', async () => {
    // The count starts again each minute, so stay inside one.
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 10_000) await new Promise((r) => setTimeout(r, left));
    const answers = await Promise.all(Array.from({ length: 300 }, () => api('/api/rooms/abcdefghij', { key: 'guess' })));
    expect(answers.filter((a) => a.status !== 429).length).toBeLessThanOrEqual(240);
  }, 30_000);
});
