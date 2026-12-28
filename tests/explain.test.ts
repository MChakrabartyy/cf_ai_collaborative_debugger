import { loadPyodide } from 'pyodide';
import { describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import { pythonRecorder } from '../recorder/python';
import { check } from '../shared/checks';
import type { Recording, Run, Step } from '../shared/trace';
import { callers, changedAt, firstDifference, historyOf, previousSteps, sharedNames } from '../shared/explain';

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

  it('names who asked a generator for each of its values', async () => {
    const javascript = await recordJavaScript(`function* gen(list) {
  let n = 0;
  while (true) { n += 1; yield h(n); }
}
function h(n) { return n; }
const it = gen([]);
function a() { const x = it.next(); return x; }
function b() { const y = it.next(); return y; }
a();
b();`);
    const python = pythonRecorder(await loadPyodide(), 5000)(`def gen(list):
    n = 0
    while True:
        n += 1; yield h(n)
def h(n):
    return n
it = gen([])
def a():
    x = next(it); return x
def b():
    y = next(it); return y
a()
b()`);
    for (const run of [javascript, python]) {
      const at = (fn: string) => run.steps.flatMap((s, i) => (s.fn === fn ? [callers(run, i).map((c) => c.fn)] : []));
      expect(at('h')).toEqual([['gen', 'a', null], ['gen', 'b', null]]);
      expect(at('gen')[0]).toEqual(['a', null]);
      expect(at('gen').at(-1)).toEqual(['b', null]);
      // It is still one call, so its values have one history.
      expect(historyOf(run.steps, lastIn(run.steps, 'gen'), 'n').map((m) => m.value.text)).toEqual(['0', '1', '2']);
      expect(new Set(run.steps.filter((s) => s.fn === 'gen').map((s) => s.frame)).size).toBe(1);
    }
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
    expect(sharedNames(run.steps[at]!, callers(run, at))('basket')).toEqual(['ana', 'ben']);
    const end = run.steps.length - 1;
    expect(sharedNames(run.steps[end]!, [])('ana')).toEqual(['ben']);
    expect(sharedNames(run.steps[end]!, [])('own')).toEqual([]);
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

it('does not run a size, length or name that the program made itself', async () => {
  const run = await recordJavaScript(`let hits = 0;
class M extends Map { get size() { hits++; return super.size; } }
class S extends Set { get size() { hits++; return super.size; } }
class U extends Uint8Array { get length() { hits++; return 9; } }
class N { static get name() { hits++; return 'N'; } }
class R extends RegExp { get source() { hits++; return 'a'; } get flags() { hits++; return ''; } get global() { hits++; return true; } }
const all = [new M(), new S([1]), new R('b', 'im'), new U(2), new N(), new DataView(new ArrayBuffer(1))];
console.log(hits);`);
  expect(run.output).toEqual(['0']);
  expect(run.steps.at(-1)!.values.all!.text).toContain('/b/im');
});

it('keeps the order of promises for arrows without braces', async () => {
  const run = await recordJavaScript(`const f = async () => 1;
const g = async () => { return 2; };
f().then(() => console.log('f'));
g().then(() => console.log('g'));
Promise.resolve().then(() => console.log('other'));`);
  expect(run.output).toEqual(['f', 'g', 'other']);
});

it('reads every shape of arrow without braces', async () => {
  const run = await recordJavaScript(`const a = () => ({ x: 1 });
const b = (n) => /* => */ (n, n + 1) // => done
const c = (x) => (y) => x + y;
const d = async (n) => await n;
const e = () =>
  5;
const o = { v: 7, get() { return [1].map((k) => k + this.v); } };
function args() { return (() => arguments[0])(); }
console.log(a().x, b(1), c(1)(2), await d(4), e(), o.get()[0], args(6), [1, 2].map((q) => q * 2, null));`);
  expect(run.ending).toEqual({ kind: 'finished' });
  expect(run.output).toEqual(['1 2 3 4 5 8 6 [2, 4]']);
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

describe('runs that did not come from our recorder', () => {
  const v = (text: string, kind: Step['values'][string]['kind'] = 'object', ref?: number) => ({ kind, text, ref });
  const run = (source: string, all: Step['values'][], more: Partial<Recording> = {}): Recording => ({
    language: 'python',
    source,
    steps: all.map((values, i) => ({ line: i + 1, event: 'line', fn: 'f(', frame: 0, depth: 0, values, printed: 0 })),
    output: [],
    ending: { kind: 'finished' },
    ...more,
  });
  const quickly = <T>(work: () => T) => {
    const start = performance.now();
    const result = work();
    expect(performance.now() - start).toBeLessThan(1_000);
    return result;
  };

  it('takes any text as a name', () => {
    const odd = (n: number) => Object.fromEntries(['(', '[', '\\', 'a(b', '$', '*', 'constructor'].map((k) => [k, v(`[${n}]`, 'list', 1)]));
    const r = run('while ( [ a(b:\n  for x in (:\n    x', [odd(1), odd(2), odd(3)], { ending: { kind: 'stopped', reason: 'steps' } });
    expect(() => check(r)).not.toThrow();
    const late = run('', [{}, { constructor: v('nan', 'number') }]);
    expect(check(late)).toMatchObject([{ rule: 'not-a-number', text: 'constructor stopped being a number here.' }]);
    expect(changedAt(late.steps, previousSteps(late.steps), 1)[0]!.was).toBeNull();
    expect(sharedNames(r.steps[0]!, [])('(')).toContain('[');
  });

  it('stays quick on a run made to be slow', () => {
    const many = (n: number, value: (i: number) => Step['values'][string]) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`n${i}`, value(i)]));
    quickly(() => check(run('x\n'.repeat(25_000), [many(20_000, () => v('Promise'))])));
    quickly(() => check(run('def f('.repeat(8_000), [many(10_000, () => v('[1]', 'list'))])));
    quickly(() => check(run('for '.repeat(12_000), [many(9_000, () => v('[1]', 'list', 1)), many(9_000, () => v('[1, 2]', 'list', 1))])));
    quickly(() => check(run('x', [many(4_000, () => v(`0.${'0'.repeat(390)}x`, 'number'))])));
    quickly(() => check(run(' \n'.repeat(1) + Array.from({ length: 300 }, (_, i) => `${' '.repeat(i)}while n1:`).join('\n'), Array.from({ length: 300 }, () => many(100, () => v('1', 'number'))), { ending: { kind: 'stopped', reason: 'steps' } })));
    const long = run('', Array.from({ length: 5_000 }, () => ({})), { output: ['x'.repeat(900_000), 'y'] });
    long.steps.forEach((s, i) => (s.printed = Math.min(i, 2)));
    const stored = { ...long, id: '', number: 1, ranBy: '', startedAt: 0 } as unknown as Run;
    quickly(() => firstDifference(stored, stored));
    const circle = run('', [many(17_000, () => v('[]', 'list', 1))], { calls: { 0: { fn: 'a', caller: 0, line: 1 } } });
    quickly(() => {
      const shared = sharedNames(circle.steps[0]!, callers(circle, 0));
      for (let i = 0; i < 200; i++) shared(`n${i}`);
    });
  });
});
