/**
 * Produces the numbers quoted in docs/results.md. Run it with `npm run measure`.
 * Everything runs on this machine, so the delay leaves out the internet.
 */
import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { recordJavaScript } from '../recorder/javascript';
import type { CreatedRoom, RoomView } from '../shared/api';
import { check } from '../shared/checks';
import { PRACTICE } from '../shared/practice';
import { startServer } from '../tests/server';
import { LiveRoom } from '../web/live';

const ROUNDS = 100;
const EDITORS = 10;
const KEYSTROKES = 500;

const server = await startServer(8899);
const make = async () => {
  for (;;) {
    const r = await fetch(`${server.url}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (r.ok) return (await r.json()) as CreatedRoom;
    if (r.status !== 429) throw new Error(await r.text());
    await sleep(5000);
  }
};
const join = (room: CreatedRoom) => new LiveRoom(`${server.url.replace('http', 'ws')}/api/rooms/${room.id}/live`, room.editKey);
async function until(what: () => boolean, name: string) {
  const end = Date.now() + 20_000;
  while (!what()) {
    if (Date.now() > end) throw new Error(`Waited too long: ${name}`);
    await sleep(2);
  }
}
const pick = (n: number) => Math.floor(Math.random() * n);

/** Three people type and drop out at random. Nothing typed may go missing. */
async function merging() {
  let typed = 0;
  let missing = 0;
  let different = 0;
  let drops = 0;
  const room = await make();
  const people = [join(room), join(room), join(room)];
  await until(() => people.every((p) => p.synced), 'first sync');
  for (let round = 0; round < ROUNDS; round++) {
    const words: string[] = [];
    const offline = people.filter(() => Math.random() < 0.4);
    offline.forEach((p) => p.disconnect());
    drops += offline.length;
    for (let i = 0; i < 12; i++) {
      const who = pick(3);
      const word = `<${round}.${i}.${who}>`;
      const { text } = people[who]!;
      // Put it between words, since splitting someone's word is a fair edit too.
      const gaps = [0, ...[...text.toString().matchAll(/>/g)].map((m) => m.index + 1)];
      text.insert(gaps[pick(gaps.length)]!, word);
      words.push(word);
      if (Math.random() < 0.3) await sleep(pick(5));
    }
    for (const p of offline) p.connect();
    await until(() => people.every((p) => p.synced && p.saved), `round ${round}`);
    await sleep(30);
    const [a, ...rest] = people.map((p) => p.text.toString());
    const { source } = (await (await fetch(`${server.url}/api/rooms/${room.id}`, { headers: { Authorization: `Bearer ${room.editKey}` } })).json()) as RoomView;
    if ([...rest, source].some((t) => t !== a)) different++;
    typed += words.length;
    missing += words.filter((w) => !source.includes(w)).length;
    if (a!.length > 4000) {
      people[0]!.text.delete(0, a!.length);
      await until(() => people.every((p) => p.text.length === 0), 'clearing');
    }
  }
  people.forEach((p) => p.close());
  return { rounds: ROUNDS, typed, drops, missing, roundsWhereCopiesDiffered: different };
}

/** One keystroke at a time, timed until the slowest of the others has it. */
async function delay() {
  const room = await make();
  const people = Array.from({ length: EDITORS }, () => join(room));
  await until(() => people.every((p) => p.synced), 'ten people');
  const times: number[] = [];
  for (let i = 0; i < KEYSTROKES; i++) {
    const from = people[i % EDITORS]!;
    const others = people.filter((p) => p !== from);
    const seen = Promise.all(others.map((p) => new Promise<void>((done) => p.text.observe(function see() {
      p.text.unobserve(see);
      done();
    }))));
    const start = performance.now();
    from.text.insert(from.text.length, 'x');
    await seen;
    times.push(performance.now() - start);
    await sleep(10);
  }
  people.forEach((p) => p.close());
  times.sort((a, b) => a - b);
  const at = (q: number) => Number(times[Math.floor(times.length * q)]!.toFixed(1));
  return { editors: EDITORS, keystrokes: KEYSTROKES, medianMs: at(0.5), p95Ms: at(0.95), worstMs: Number(times.at(-1)!.toFixed(1)) };
}

/** A recorded program must print what it prints without the recorder. */
async function recorder() {
  let programs = 0;
  let same = 0;
  for (const bug of PRACTICE.filter((b) => b.language === 'javascript')) {
    for (const source of [bug.source, bug.fixed]) {
      const plain = execFileSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();
      const { output } = await recordJavaScript(source);
      programs++;
      if (output.join('\n') === plain) same++;
      else console.error('Different output:', bug.slug, JSON.stringify(plain), JSON.stringify(output));
    }
  }
  return { programs, same };
}

/** How often the checks point at the step that the answer names. */
async function checks() {
  const bugs = PRACTICE.filter((b) => b.language === 'javascript');
  let found = 0;
  for (const bug of bugs) {
    const run = await recordJavaScript(bug.source);
    if (check(run).some((f) => run.steps[f.step]?.line === bug.answer.line)) found++;
  }
  return { javascriptBugs: bugs.length, found };
}

try {
  console.log(JSON.stringify({ machine: `${cpus().length} × ${cpus()[0]?.model}`, node: process.version, merging: await merging(), delay: await delay(), recorder: await recorder(), checks: await checks() }, null, 2));
} finally {
  server.stop();
}
process.exit(0);
