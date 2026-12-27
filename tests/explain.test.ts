import { describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import { check } from '../shared/checks';
import type { Run } from '../shared/trace';
import { alsoKnownAs, callers, firstDifference, historyOf } from '../shared/explain';

const lastIn = (steps: { fn: string | null }[], fn: string) => steps.map((s) => s.fn).lastIndexOf(fn);

describe('what led to a step', () => {
  it('names every caller, the nearest first, even one that has no step yet', async () => {
    const run = await recordJavaScript(`function inner(n) {
  const twice = n * 2;
  return twice;
}
function outer(n) { return inner(n + 1); }
const start = 3;
outer(start);`);
    const at = lastIn(run.steps, 'inner');
    expect(callers(run, at).map((c) => [c.fn, c.line, c.values && Object.keys(c.values)])).toEqual([
      ['outer', 5, null],
      [null, 7, ['start']],
    ]);
  });

  it('says when two names hold the same list, also across a call', async () => {
    const run = await recordJavaScript(`function add(basket, x) {
  basket.push(x);
}
const ana = [];
const ben = ana;
const own = [];
add(ben, 'pear');`);
    const at = lastIn(run.steps, 'add');
    expect(alsoKnownAs(run.steps[at]!, callers(run, at), 'basket')).toEqual(['ana', 'ben']);
    const end = run.steps.length - 1;
    expect(alsoKnownAs(run.steps[end]!, [], 'ana')).toEqual(['ben']);
    expect(alsoKnownAs(run.steps[end]!, [], 'own')).toEqual([]);
  });

  it('keeps the history of one call apart from the next', async () => {
    const run = await recordJavaScript(`function up(n) {
  let sum = n;
  sum += 1;
  sum += 1;
  return sum;
}
up(1);
up(10);`);
    const at = lastIn(run.steps, 'up');
    expect(historyOf(run.steps, at, 'sum').map((m) => m.value.text)).toEqual(['10', '11', '12']);
  });

  it('survives calls that point at each other', () => {
    const step = { line: 1, event: 'line' as const, fn: 'a', frame: 1, depth: 1, values: {}, printed: 0 };
    const calls = { 1: { fn: 'a', caller: 2, line: 1 }, 2: { fn: 'b', caller: 1, line: 1 } };
    expect(callers({ language: 'javascript', source: '', steps: [step], calls, output: [], ending: { kind: 'finished' } }, 0).length).toBeLessThanOrEqual(1000);
  });
});

describe('calls that wait', () => {
  const madeBy = async (source: string, fn: string) => {
    const run = await recordJavaScript(source);
    expect(run.ending).toEqual({ kind: 'finished' });
    const first = new Map(run.steps.map((s, i) => [s.frame, i] as const).reverse());
    return [...first.values()].reverse().filter((i) => run.steps[i]!.fn === fn)
      .map((i) => callers(run, i).map((c) => `${c.fn ?? 'main'} ${c.line}`).join(' < '));
  };
  const wait = 'const wait = () => new Promise((done) => setTimeout(done, 1));\n';

  it('gives calls started together the same caller', async () => {
    expect(await madeBy(`${wait}async function f(n) { await wait(); return n; }
await Promise.all([f(1), f(2), f(3)]);`, 'f')).toEqual(['main 3', 'main 3', 'main 3']);
  });

  it('knows who calls after a wait, in the same expression too', async () => {
    expect(await madeBy(`${wait}function g(n) { return n; }
async function f(n) { return g(await wait() ?? n); }
await Promise.all([f(1), f(2)]);`, 'g')).toEqual(['f 3 < main 4', 'f 3 < main 4']);
  });

  it('does not blame a waiting call for what a timer or a generator does', async () => {
    expect(await madeBy(`${wait}function tick() { const t = 1; }
async function f() { await wait(); await wait(); }
setTimeout(tick, 1);
await f();`, 'tick')).toEqual(['main null']);
    expect(await madeBy(`function h(n) { return n; }
function* two() { yield 1; yield (2, 3); yield; }
const all = [...two(), h(1)];`, 'h')).toEqual(['main 3']);
  });

  it('still finds the line of an error after a wait', async () => {
    const run = await recordJavaScript(`${wait}await wait();\nconst x = 1;\nnull.x;`);
    expect(run.ending).toMatchObject({ kind: 'error', line: 4 });
  });
});

it('sees a difference in what was printed, tested or returned', async () => {
  const run = async (source: string) => (await recordJavaScript(source)) as Run;
  expect(firstDifference(await run('console.log(1)'), await run('console.log(2)'))).toBe(0);
  const f = (n: number) => `const f = () => ${n};\nconst a = 1;\nif (f() > 1) a;`;
  expect(firstDifference(await run(f(1)), await run(f(2)))).toBe(2); // const f, const a, then the return
  expect(firstDifference(await run(f(1)), await run(f(1)))).toBe(-1);
});

it('does not run overridden methods of maps, dates or errors', async () => {
  const run = await recordJavaScript(`class M extends Map { entries() { console.log('ran'); return []; } }
class D extends Date { getTime() { console.log('ran'); return 0; } }
class E extends Error { get name() { console.log('ran'); return 'E'; } }
const all = [new M([[1, 2]]), new D(0), new E('no'), new TypeError('bad'), /a/g];`);
  expect(run.output).toEqual([]);
  expect(run.steps.at(-1)!.values.all!.text).toBe('[Map(1) { 1 => 2 }, 1970-01-01T00:00:00.000Z, [getter]: no, TypeError: bad, /a/g]');
});

it('tells equal lists from the same list', async () => {
  const code = (b: string) => `const a = [1], b = ${b};\nfunction change(x) { x.push(2); if (b !== a) b.push(2); }\nchange(a);`;
  const rules = async (b: string) => check(await recordJavaScript(code(b))).map((f) => f.rule);
  expect(await rules('[1]')).not.toContain('same-object');
  expect(await rules('a')).toContain('same-object');
});

it('does not run a getter inside a list', async () => {
  const run = await recordJavaScript(`const list = [1];
Object.defineProperty(list, 0, { get() { console.log('ran'); return 1; } });
const x = 1;`);
  expect(run.output).toEqual([]);
  expect(run.steps.at(-1)!.values.list!.text).toBe('[[getter]]');
});

describe('TypeScript', () => {
  it('runs without its types and keeps the line numbers', async () => {
    const run = await recordJavaScript(`interface Item {
  price: number;
}
enum Size { Small, Big }
const cart: Item[] = [{ price: 12 }];
const size = Size.Big as Size;
console.log(cart[0]!.price, size);`);
    expect(run.ending).toEqual({ kind: 'finished' });
    expect(run.output).toEqual(['12 1']);
    expect(run.steps.at(-1)!.line).toBe(7);
  });

  it('points at the real mistake', async () => {
    const run = await recordJavaScript('interface A { x: number }\nconst a: A = { x: 1 };\nconst b = ;');
    expect(run.ending).toMatchObject({ kind: 'error', line: 3 });
    const plain = await recordJavaScript('const a = 1;\nconst b = ;');
    expect(plain.ending).toEqual({ kind: 'error', message: 'SyntaxError: Unexpected token', line: 2 });
  });
});
