import { describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import type { Recording } from '../shared/trace';

const run = (source: string, ms?: number, scope?: object) => recordJavaScript(source, ms, scope);
/** Each step as [line, event, name=value...], which is easy to check by hand. */
const brief = (r: Recording) =>
  r.steps.map((s) =>
    [s.line, s.event, ...Object.entries(s.values).map(([k, v]) => `${k}=${v.text}`), s.result && `-> ${s.result.text}`]
      .filter((x) => x !== undefined)
      .join(' '),
  );

describe('JavaScript steps', () => {
  it('lets a function share its name with a var or another function', async () => {
    const r = await run(`function f() { var g = 1; function g() {} return g; }
function h() { function a() { return 1; } function a() { return a.name + 2; } return a(); }
const k = (b) => { function b() { return this === undefined; } if (true) { var b; } return b(); };
console.log(f(), h(), k(0));`);
    expect([r.ending, r.output]).toEqual([{ kind: 'finished' }, ['1 a2 true']]);
  });

  it('waits for what a timer awaited', async () => {
    const r = await run('setTimeout(async () => { for (let i = 0; i < 20; i++) await i; console.log("late"); setTimeout(() => console.log("later"), 5); }, 10);');
    expect([r.ending, r.output]).toEqual([{ kind: 'finished' }, ['late', 'later']]);
  });

  it('records a variable called __proto__', async () => {
    const r = await run('let __proto__ = { n: 1 };\n__proto__.n++;');
    expect(structuredClone(r.steps).map((s) => Object.entries(s.values).map(([k, v]) => `${k} ${v.text}`))).toEqual([['__proto__ { n: 1 }'], ['__proto__ { n: 2 }']]);
  });

  it('reads no more of an inner iterator\'s result than the language does', async () => {
    const source = `const seen = [];
const spy = new Proxy({}, { get: (_, trap) => (...args) => { seen.push(trap + ' ' + String(args[1])); return Reflect[trap](...args); } });
let n = 0;
const inner = { [Symbol.iterator]() { return this; }, next: () => new Proxy({ value: 7, done: n++ > 0 }, spy) };
function* g() { yield* inner; }
const it = g();
const first = it.next();
const v = first.value;
it.next();
console.log(v, seen.join());`;
    const plain: string[] = [];
    new Function('console', source)({ log: (...args: unknown[]) => plain.push(args.join(' ')) });
    expect((await run(source)).output).toEqual(plain);
  });

  it('returns nothing from a bare return, whatever undefined means there', async () => {
    const r = await run('function f(undefined) { return; }\nfunction g() { if (true) return; let undefined; }\nconsole.log(f(1), g());');
    expect(r).toMatchObject({ ending: { kind: 'finished' }, output: ['undefined undefined'] });
  });

  it('shows what is behind a proxy without running its traps', async () => {
    const r = await run(`const seen = [];
const spy = new Proxy({}, { get: (_, trap) => (...args) => { seen.push(trap); return Reflect[trap](...args); } });
const o = new Proxy({ a: 1 }, spy);
const list = new Proxy([1, 2], spy);
const map = new Proxy(new Map([[1, 2]]), spy);
const child = Object.create(o, { b: { value: 2, enumerable: true } });
const Cls = new Proxy(class Cat { n = 1 }, spy);
const { proxy: gone, revoke } = Proxy.revocable({ c: 3 }, spy);
revoke();
const nested = [o, { o }];
console.log(seen.length, o, Proxy.name, o instanceof Object, seen);
const cat = Reflect.construct(Cls, []);
const after = seen.length;`);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.output).toEqual(['0 { a: 1 } Proxy true ["getPrototypeOf"]']);
    const shown = Object.fromEntries(Object.entries(r.steps.at(-1)!.values).map(([k, v]) => [k, v.text]));
    expect(shown).toMatchObject({ o: '{ a: 1 }', list: '[1, 2]', map: 'Map(1) { 1 => 2 }', child: '{ b: 2 }', gone: '{ c: 3 }', nested: '[{ a: 1 }, { o: { a: 1 } }]', cat: 'Cat { n: 1 }', after: '3' });
    expect(r.steps.at(-1)!.values.list!.kind).toBe('list');
  });

  it('calls a timer the way a browser does', async () => {
    const r = await run(`setTimeout(function (a) { console.log(this === globalThis, a); }, 0, 5);
setTimeout(function () { console.log(this.n); }.bind({ n: 2 }), 1);`);
    expect(r.output).toEqual(['true 5', '2']);
    expect(r.steps.filter((s) => s.fn === 'function')[0]!.values).toEqual({ a: { kind: 'number', text: '5' } });
  });

  it('also sees timers and output that go through the global object', async () => {
    const own = [globalThis.setTimeout, globalThis.console];
    const r = await run('globalThis.setTimeout(() => globalThis.console.log("late"), 60); const t = globalThis.setInterval(() => {}, 1); globalThis.clearInterval(t);', undefined, globalThis);
    expect(r.output).toEqual(['late']);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect([globalThis.setTimeout, globalThis.console]).toEqual(own);
  });

  it('leaves every name in the program alone', async () => {
    for (const name of ['__f', '__c', '__e', '__fc', '___f', '\\u005f_f']) {
      const r = await recordJavaScript(`function f(${name}) { try { throw ${name} + 1 } catch (e) { return e } }\nconst ${name} = 1;\nconst g = (x) => ${name} + x;\nconsole.log(f(1), g(2), ${name});`);
      expect([name, r.ending, r.output]).toEqual([name, { kind: 'finished' }, ['2 3 1']]);
      expect(r.steps.some((s) => s.fn === 'f')).toBe(true);
    }
  });

  it('records the cart bug the way a person would walk through it', async () => {
    const r = await run(`function total(items) {
  let sum = 0;
  for (const item of items) {
    sum = sum + item.price;
  }
  return sum;
}
const cart = [{ price: 12 }, { price: "28" }];
console.log(total(cart));`);
    const items = 'items=[{ price: 12 }, { price: "28" }]';
    expect(brief(r)).toEqual([
      '8 line cart=[{ price: 12 }, { price: "28" }]',
      `2 line ${items} sum=0`,
      `3 loop ${items} sum=0 item={ price: 12 }`,
      `4 line ${items} sum=12 item={ price: 12 }`,
      `3 loop ${items} sum=12 item={ price: "28" }`,
      `4 line ${items} sum="1228" item={ price: "28" }`,
      `6 return ${items} sum="1228" -> "1228"`,
      '9 line cart=[{ price: 12 }, { price: "28" }]',
    ]);
    expect(r.output).toEqual(['1228']);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.steps.at(-1)).toMatchObject({ fn: null, depth: 0, printed: 1 });
    expect(r.steps[1]).toMatchObject({ fn: 'total', depth: 1, printed: 0 });
  });

  it('records every test of a counting loop, including the last one', async () => {
    const r = await run('for (let i = 0; i < 2; i++) console.log(i);');
    expect(brief(r)).toEqual([
      '1 test i=0 -> true',
      '1 line i=0',
      '1 test i=1 -> true',
      '1 line i=1',
      '1 test i=2 -> false',
    ]);
  });

  it('gives each call of a recursive function its own number', async () => {
    const r = await run('const f = (n) => n === 0 ? 0 : n + f(n - 1);\nf(2);');
    const returns = r.steps.filter((s) => s.event === 'return');
    expect(returns.map((s) => [s.fn, s.depth, s.result?.text])).toEqual([
      ['f', 3, '0'],
      ['f', 2, '1'],
      ['f', 1, '3'],
    ]);
    expect(new Set(returns.map((s) => s.frame)).size).toBe(3);
  });

  it('names the deepest line that failed', async () => {
    const r = await run('function name(u) {\n  return u.name.toUpperCase();\n}\nname({ name: "a" });\nname({});');
    expect(r.ending).toMatchObject({ kind: 'error', line: 2 });
    expect(r.steps.at(-1)?.line).toBe(4);
  });

  it('names the line of a loop or case that failed, not the line before it', async () => {
    const line = async (source: string) => {
      const { ending } = await run(source);
      return ending.kind === 'error' ? ending.line : ending;
    };
    expect(await line('for (let i = 0; i < 2; missing()) {\n  const x = 1;\n}')).toBe(1);
    expect(await line('for (let i = 0; i < 2;\n  missing())\n  i;')).toBe(2);
    expect(await line('for (const { a } of [{}, null]) {\n  const x = 1;\n}')).toBe(1);
    expect(await line('for (const [x] of [[], null]) {\n  continue;\n}')).toBe(1);
    expect(await line('let i = 0;\na: for (const [x] of [[], null]) {\n  for (const y of [1]) {\n    if (y)\n      continue a;\n  }\n}')).toBe(2);
    expect(await line('for (const [x] of [[], null]) {\n  try { continue; }\n  finally {\n    i = 1;\n  }\n}\nvar i;')).toBe(1);
    expect(await line('try {\n  missing();\n} finally {\n  const x = 1;\n}')).toBe(2);
    expect(await line('switch (1) {\n  case 2: break;\n  case missing(): break;\n}')).toBe(3);
  });

  it('names the last throw of an error that was handled before', async () => {
    const line = async (source: string) => {
      const { ending } = await run(source);
      return ending.kind === 'error' ? ending.line : ending;
    };
    const start = 'const e = new Error("boom");\nfunction f() { throw e; }\n';
    expect(await line(`${start}try { f(); } catch {}\nthrow e;`)).toBe(4);
    expect(await line(`${start}try { f(); } catch {}\nfunction g() { const x = 1;\n throw (e); }\ng();`)).toBe(5);
    // On its way out it keeps the first line.
    expect(await line(`${start}try { f(); } catch (x) {\n throw x;\n}`)).toBe(2);
    expect(await line(`${start}try { f(); } finally {\n console.log(1);\n}`)).toBe(2);
  });

  it('knows who called what while an inner generator is paused', async () => {
    const depths = async (source: string) => (await run(source)).steps.filter((s) => s.fn === 'h').map((s) => s.depth);
    const h = 'function h() { return 1; }\n';
    expect(await depths(`${h}function* g() { yield* [1, 2]; }\nconst it = g(); const xs = [it.next(), h(), it.next(), h(), it.next(), h()];`)).toEqual([1, 1, 1]);
    expect(await depths(`${h}function* a() { yield 1; }\nfunction* g() { yield* a(); }\nconst it = g(); const xs = [it.next(), h(), it.next(), h()];`)).toEqual([1, 1]);
    expect(await depths(`${h}function* g() { return [yield* [1], h()]; }\nconst xs = [...g()];`)).toEqual([2]);
    for (const list of ['[1, 2]', '(async function* () { yield 1; yield 2; })()']) {
      expect(await depths(`${h}async function f() { for await (const x of ${list}) { if (x === 2) break; } h(); }\nconst xs = [f(), h()]; await xs[0]; h();`)).toEqual([1, 2, 1]);
    }
    for (const y of ['yield* [1]', 'yield 1', 'yield* (async function* () { yield 1; })()']) {
      expect(await depths(`${h}async function* g() { ${y}; }\nconst it = g(); const xs = [it.next(), h()]; await xs[0]; const ys = [it.next(), h()];`)).toEqual([1, 1]);
    }
  });

  it('knows who asked a generator for its next value, each time', async () => {
    const callers = async (last: string) => {
      const r = await run(`function h() { return 1; }
function* gen() { try { yield 1; yield 2; } finally { h(); } }
const it = gen();
function a() { it.next(); }
function b() { return [${last}, h()]; }
a();
b();`);
      return Object.values(r.calls!).filter((c) => c.fn === 'h').map((c) => r.calls![c.caller!]?.fn);
    };
    expect(await callers('it.next()')).toEqual(['b']);
    expect(await callers('it.return(1)')).toEqual(['gen', 'b']);
    expect(await callers('(() => { try { it.throw(1) } catch {} })()')).toEqual(['gen', 'b']);
    expect(await callers('(it.next(), it.next())')).toEqual(['gen', 'b']);
  });

  it('knows who asked an async generator for its next value, each time', async () => {
    const callers = async (body: string, last: string) => {
      const r = await run(`function h() { return 1; }
async function* gen() { ${body} }
const it = gen();
async function a() { await it.next(); }
async function b() { return ${last}; }
await a();
await b();`);
      expect(r.ending.kind).toBe('finished');
      return Object.values(r.calls!).filter((c) => c.fn === 'h').map((c) => [r.calls![c.caller!]!.fn, r.calls![r.calls![c.caller!]!.caller!]?.fn]);
    };
    const inGen = ['gen', 'b'];
    const inB = ['b', null];
    for (const body of ['yield 1; h(); yield 2;', 'yield* [1]; h(); yield 2;', 'yield* (async function* () { yield 1; })(); h(); yield 2;', 'yield 1; await 0; h(); yield 2;']) {
      expect(await callers(body, 'await it.next()'), body).toEqual([inGen]);
    }
    expect(await callers('yield 1; h(); yield 2;', '[it.next(), h()]')).toEqual([inGen, inB]);
    expect(await callers('yield 1; yield 2; h();', 'await Promise.all([it.next(), it.next()])')).toEqual([inGen]);
    expect(await callers('try { yield 1; } catch { h(); }', 'await it.throw(1)')).toEqual([inGen]);
  });

  it('carries on after an error that the code catches', async () => {
    const r = await run('let ok = false;\ntry {\n  null.x;\n} catch (e) {\n  ok = true;\n}\nthrow new Error("later");');
    expect(r.steps.at(-1)?.values.ok?.text).toBe('true');
    expect(r.ending).toEqual({ kind: 'error', message: 'Error: later', line: 7 });
  });

  it('keeps the recording when an error cannot be turned into text', async () => {
    for (const made of ['class extends Error { get message() { throw 1; } }', 'class extends Error { name = Symbol("odd"); }']) {
      const r = await run(`const Broken = ${made};\nconst x = 1;\nthrow new Broken();`);
      expect(r.ending).toEqual({ kind: 'error', message: expect.stringContaining('Threw '), line: 3 });
      expect(r.steps.at(-1)!.values.x!.text).toBe('1');
    }
  });

  it('reports a syntax error with its line', async () => {
    const r = await run('let a = 1;\nlet b = ;');
    expect(r.ending).toEqual({ kind: 'error', message: 'SyntaxError: Unexpected token', line: 2 });
  });

  it('waits for promises and timers', async () => {
    const r = await run(`const wait = (ms) => new Promise((done) => setTimeout(done, ms));
await wait(5);
console.log("one");
setTimeout(() => { console.log("two"); }, 5);`);
    expect(r.output).toEqual(['one', 'two']);
    expect(r.ending.kind).toBe('finished');
  });
});

describe('JavaScript that is hard to rewrite', () => {
  const cases: [string, string, string[]][] = [
    ['no semicolons', 'let a = 1\nlet b = [1, 2]\n;[a, b[0]] = [b[1], a]\nconsole.log(a, b[0])', ['2 1']],
    ['no braces', 'let n = 3, s = ""\nwhile (n) if (n-- % 2) s += "o"; else s += "e"\nconsole.log(s)', ['oeo']],
    ['do while', 'let n = 0\ndo n++; while (n < 3)\nconsole.log(n)', ['3']],
    ['arrow returning an object', 'const f = (x) => ({ x });\nconsole.log(f(1))', ['{ x: 1 }']],
    ['arrow returning an arrow', 'const add = a => b => a + b\nconsole.log(add(1)(2))', ['3']],
    ['async arrow', 'const f = async (x) => (await x) + 1;\nconsole.log(await f(Promise.resolve(1)))', ['2']],
    ['labels', 'outer: for (const a of [1, 2]) { for (const b of [1, 2]) { if (b === 2) continue outer; console.log(a, b) } }', ['1 1', '2 1']],
    ['two labels on one loop', 'let n = 0; outer: inner: for (let i = 0; i < 2; i++) { n++; continue outer; } a: b: { n++; break a }\nconsole.log(n)', ['3']],
    ['switch', 'function f(x) { switch (x) { case 1: return "one"; default: { break } } return }\nconsole.log(f(1), f(2))', ['one undefined']],
    ['generator', 'function* g() { const got = yield 1; yield got * 2 }\nconst it = g(); it.next();\nconsole.log(it.next(4).value)', ['8']],
    ['inner generator', 'function* a() { try { const x = yield 1; console.log(x); yield 2 } finally { console.log("closed") } return 3 }\nfunction* g() { const r = yield* a(); console.log(r); yield* "z" }\nconst it = g(); it.next(); it.next("in"); it.return(9);\nconsole.log([...g()])', ['in', 'closed', 'undefined', 'closed', '3', '[1, 2, "z"]']],
    ['inner generator that is told of an error', 'function* a() { try { yield 1 } catch (e) { yield e } }\nfunction* g() { yield* a() }\nconst it = g(); it.next();\nconsole.log(it.throw(5).value); function* n() { yield* 5 }\ntry { [...n()] } catch (e) { console.log(e instanceof TypeError) }', ['5', 'true']],
    ['async inner generator', 'async function* a() { yield 1; yield Promise.resolve(2) }\nasync function* g() { yield* a(); yield* [Promise.resolve(3)] }\nfor await (const x of g()) console.log(x)', ['1', '2', '3']],
    ['inner iterator that counts its reads', 'let reads = 0; const inner = { [Symbol.iterator]() { return this }, next: () => ({ value: 7, get done() { return ++reads > 1 } }) };\nfunction* g() { yield* inner }\nconst step = g().next(); console.log(step.value, reads)', ['7 1']],
    ['for await', 'const it = { [Symbol.asyncIterator]() { let n = 0; return { next: async () => ({ value: ++n, done: n > 3 }), return: async () => { console.log("closed"); return {} } } } };\nfor await (const x of it) console.log(x);\nfor await (const x of it) { console.log(x); break }\nfor await (const x of [Promise.resolve(7)]) console.log(x);\ntry { for await (const x of 5) {} } catch (e) { console.log(e instanceof TypeError) }', ['1', '2', '3', '1', 'closed', '7', 'true']],
    ['class with fields, super and getters', 'class A { #n = 1; get n() { return this.#n } static make() { return new this() } }\nclass B extends A { constructor() { super(); this.m = 2 } }\nconst b = B.make()\nconsole.log(b.n + b.m)', ['3']],
    ['destructuring with defaults', 'const { a = 1, ...rest } = { b: 2 }; function f([x, y = x] = [5]) { return x + y }\nconsole.log(a, rest, f())', ['1 { b: 2 } 10']],
    ['shadowed names', 'const x = 1; { const x = 2; console.log(x) } const f = (x) => { { let x = 4; } return x }\nconsole.log(f(3), x)', ['2', '3 1']],
    ['names used before they exist', 'function f() { return later } const later = 5\nconsole.log(f())', ['5']],
    ['hoisted function in a block', '{ console.log(f()); function f() { return 1 } }', ['1']],
    ['finally', 'function f() { try { return "try" } finally { console.log("finally") } }\nconsole.log(f())', ['finally', 'try']],
    ['tagged and nested templates', 'const t = (s, ...v) => s.raw.join("|") + v;\nconsole.log(t`a${[1].map((x) => `${x + 1}`)}b`)', ['a|b2']],
    ['this in methods', 'const o = { n: 2, twice() { return [1].map(() => this.n * 2)[0] } };\nconsole.log(o.twice())', ['4']],
    ['getters are not run', 'let hits = 0; const o = { get x() { hits++; return 1 } };\nconsole.log(o, hits)', ['{ x: [getter] } 0']],
    ['circular objects', 'const o = {}; o.me = o; console.log(o)', ['{ me: [circular] }']],
    ['maps and sets', 'console.log(new Map([["a", 1]]), new Set([1]))', ['Map(1) { "a" => 1 } Set(1) { 1 }']],
    ['own names called console and self', 'const self = 1; { const console = 2 } console.log(self)', ['1']],
  ];
  it.each(cases)('%s', async (_, source, output) => {
    const r = await run(source);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.output).toEqual(output);
  });
});

describe('JavaScript limits', () => {
  const stopped = (reason: string) => ({ kind: 'stopped', reason });
  it('stops an endless loop', async () => {
    expect((await run('while (true) {}')).ending).toEqual(stopped('steps'));
    expect((await run('for (;;) { try { null.x } catch {} }')).ending).toEqual(stopped('steps'));
  });
  it('stops code that waits for ever', async () => {
    expect((await run('await new Promise(() => {})', 50)).ending).toEqual(stopped('time'));
    expect((await run('setInterval(() => {}, 5)', 50)).ending).toEqual(stopped('time'));
  });
  it('stops a recording that gets too big', async () => {
    const r = await run('const big = Array.from({ length: 40 }, () => "x".repeat(300)); const all = {};\nfor (let i = 0; i < 4000; i++) { console.log("y".repeat(2000)) }');
    expect(r.ending).toEqual(stopped('size'));
    expect(JSON.stringify(r).length).toBeLessThan(1_000_000);
  });
  it('ends endless recursion with the real error', async () => {
    expect((await run('function f() { f() }\nf()')).ending).toMatchObject({ kind: 'error', message: expect.stringContaining('call stack') });
  });
  it('refuses import', async () => {
    expect((await run('import fs from "fs"')).ending).toMatchObject({ kind: 'error', line: 1 });
  });

  it('stops before a recording is too large to save', async () => {
    const programs = ['\\x00', '\\u4e2d', '\\ud800'].map((text) => `for (let i = 0; i < 400; i++) console.log('${text}'.repeat(2000));`);
    for (const source of [...programs, 'while ("\u754c".repeat(200)) {}', `function ${'\u754c'.repeat(200)}() { while (true) {} }\n${'\u754c'.repeat(200)}()`]) {
      const r = await recordJavaScript(source);
      expect(r.ending).toEqual({ kind: 'stopped', reason: 'size' });
      expect(new TextEncoder().encode(JSON.stringify(r)).length).toBeLessThan(1_000_000);
    }
  });
});
