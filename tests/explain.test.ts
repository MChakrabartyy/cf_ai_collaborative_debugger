import { describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import { alsoKnownAs, callers, historyOf } from '../shared/explain';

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
