import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, it } from 'vitest';
import { pythonRecorder } from '../recorder/python';
import { callers, sharedNames } from '../shared/explain';
import type { Recording } from '../shared/trace';

let run: (source: string) => Recording;
beforeAll(async () => {
  run = pythonRecorder(await loadPyodide(), 1500);
}, 60_000);

const brief = (r: Recording) =>
  r.steps.map((s) =>
    [s.line, s.event, ...Object.entries(s.values).map(([k, v]) => `${k}=${v.text}`), s.result && `-> ${s.result.text}`]
      .filter((x) => x !== undefined)
      .join(' '),
  );

describe('Python steps', () => {
  it('shortens a very long function name', () => {
    const name = 'f'.repeat(300);
    const names = run(`def ${name}():\n    return 1\n${name}()`).steps.flatMap((s) => s.fn ?? []);
    expect(names.map((n) => n.length)).toEqual([200]);
  });

  it('keeps the step of a line on which something else came to its end', () => {
    const r = run(`class Two:
    def __init__(self): self.n = 0
    def __iter__(self): return self
    def __next__(self):
        self.n += 1
        if self.n > 2: raise StopIteration
        return self.n
def inner():
    yield 1
    return 2
def outer():
    return (yield from inner())
def fails():
    return [n for n in Two()][5]
g = outer()
next(g)
try: next(g)
except StopIteration as e: got = e.value
pairs = [n for n in Two()]
last = 0
try: fails()
except IndexError: last = 1`);
    expect(r.ending).toEqual({ kind: 'finished' });
    const steps = r.steps.map((s) => [s.line, s.fn, s.event, s.result?.text ?? s.values.pairs?.text]);
    expect(steps).toContainEqual([12, 'outer', 'return', '2']);
    expect(steps).toContainEqual([22, null, 'line', '[1, 2]']);
    // An error that leaves the call is still not a return.
    expect(steps.filter((s) => s[1] === 'fails' && s[2] === 'return')).toEqual([]);
  });

  it('finishes the line a paused call stopped on once it goes on', () => {
    const r = run(`def echo():
    said = yield 1
    yield said
g = echo()
next(g)
g.send(5)
g.close()`);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.steps.filter((s) => s.fn === 'echo').map((s) => [s.line, s.event, s.values.said?.text])).toEqual([
      [2, 'return', undefined], [2, 'line', '5'], [3, 'return', '5'],
    ]);
  });

  it('shows objects that can be called, but not functions and classes', () => {
    const r = run(`import functools
class Counter:
    n = 0
    def __call__(self):
        self.n += 1
class Meta(type): pass
class Made(metaclass=Meta): pass
add = functools.partial(max, 1)
count = Counter()
count()
same = count`);
    const { values } = r.steps.at(-1)!;
    expect(Object.keys(values)).toEqual(['count', 'same']);
    expect(values.count).toMatchObject({ kind: 'object', text: 'Counter(n=1)' });
    expect(values.count!.ref).toBe(values.same!.ref);
    expect(r.steps.find((s) => s.fn === '__call__')!.values.self!.text).toBe('Counter(n=1)');
  });

  it('never prints the program\'s own objects through a library object', () => {
    const r = run(`import collections, datetime, functools, itertools
events = []
class C:
    def __repr__(self):
        events.append('read')
        return 'C'
a = collections.UserList([C()])
b = collections.UserDict({'k': [[C()]]})
c = itertools.chain([[C()]])
d = collections.ChainMap({'k': C()})
e = functools.partial(max, [C()])
day = datetime.date(2026, 1, 2)
print(events)`);
    expect(r.output).toEqual(['[]']);
    const { values } = r.steps.at(-1)!;
    expect(values.a!.text).toBe('UserList(data=[C()])');
    expect(values.day!.text).toBe('datetime.date(2026, 1, 2)');
  });

  it('reads objects without running what they define', () => {
    const r = run(`seen = []
def spy(name, value):
    return property(lambda self: (seen.append(name), value)[1])
class Meta(type):
    __name__ = spy('name', 'X')
    __mro__ = spy('mro', ())
class C(metaclass=Meta):
    __dict__ = spy('dict', {})
    __class__ = spy('class', int)
class D(dict):
    __class__ = spy('class', int)
c = C()
d = D(a=1)
print(seen)`);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.output).toEqual(['[]']);
    expect(brief(r).at(-1)).toMatch(/c=C\(\) d=D\({'a': 1}\)/);
  });

  it('runs a program as the main module', () => {
    const r = run(`from __future__ import annotations
import pickle, sys
from dataclasses import dataclass, fields
from typing import ClassVar
@dataclass
class C:
    a: int
    b: ClassVar[int] = 2
print(pickle.loads(pickle.dumps(C(1))), [f.name for f in fields(C)])
print(sys.modules['__main__'].C is C, __name__)`);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.output).toEqual(["C(a=1) ['a']", 'True __main__']);
    expect(run('import sys\nprint(hasattr(sys.modules["__main__"], "C"))').output).toEqual(['False']);
  });

  it('records the shared default list bug', () => {
    const r = run('def add(x, seen=[]):\n    seen.append(x)\n    return seen\n\na = add(1)\nb = add(2)\nprint(a, b)');
    expect(brief(r)).toEqual([
      '2 line x=1 seen=[1]',
      '3 return x=1 seen=[1] -> [1]',
      '5 line a=[1]',
      '2 line x=2 seen=[1, 2]',
      '3 return x=2 seen=[1, 2] -> [1, 2]',
      '6 line a=[1, 2] b=[1, 2]',
      '7 line a=[1, 2] b=[1, 2]',
    ]);
    expect(r.output).toEqual(['[1, 2] [1, 2]']);
    expect(r.steps[1]).toMatchObject({ fn: 'add', depth: 1 });
    expect(r.ending).toEqual({ kind: 'finished' });
  });
  it('lets go of what a finished or dropped call held', () => {
    const r = run(`events = []
class C:
    def __init__(self, n): self.n = n
    def __del__(self): events.append(self.n)
def f():
    x = C("call")
def g():
    y = C("paused")
    yield 1
    yield 2
def h():
    try:
        yield 1
    finally:
        events.append("closed")
f()
a = g()
next(a)
del a
b = h()
next(b)
del b
print(events)`);
    expect(r.output).toEqual(["['call', 'paused', 'closed']"]);
  });
  it('gives a new list a new number, and a resumed call its old one', () => {
    const r = run('def make(n):\n    t = [n]\n    return n\n\ndef g():\n    yield 1\n    yield 2\n\nfor n in range(5):\n    make(n)\nx = list(g())');
    const refs = r.steps.flatMap((s) => (s.fn === 'make' && s.event === 'line' ? [s.values.t!.ref] : []));
    expect(new Set(refs).size).toBe(5);
    expect(new Set(r.steps.filter((s) => s.fn === 'g').map((s) => s.frame)).size).toBe(1);
  });
  it('keeps the recording when an error cannot be turned into text', () => {
    const r = run('class Broken(Exception):\n    def __str__(self):\n        raise ValueError("no")\nx = 1\nraise Broken()');
    expect(r.ending).toEqual({ kind: 'error', message: 'Broken: <exception str() failed>', line: 5 });
    expect(r.steps.at(-1)!.values.x!.text).toBe('1');
  });
  it('records what an async generator yields, and not how Python wraps it', () => {
    const r = run(`class Wait:
    def __await__(self):
        yield "waiting"
async def gen():
    yield 7
    await Wait()
    yield [1, None]
    yield
async def main():
    async for x in gen():
        print(x)
it = main()
it.send(None)
try:
    it.send(None)
except StopIteration:
    pass`);
    expect(r.output).toEqual(['7', '[1, None]', 'None']);
    const yields = r.steps.filter((s) => s.fn === 'gen' && s.event === 'return').map((s) => s.result!.text);
    expect(yields).toEqual(['7', "'waiting'", '[1, None]', 'None', 'None']);
  });
  it('stops before a recording is too large to save', () => {
    const programs = ['"\\x00" * 2000', '"\\u4e2d" * 2000', '"\\ud800" * 2000'].map((text) => `for i in range(400):\n    print(${text})`);
    const name = '\u754c'.repeat(200);
    for (const source of [...programs, `def ${name}():\n    while True:\n        x = 1\n${name}()`]) {
      const r = run(source);
      expect(r.ending).toEqual({ kind: 'stopped', reason: 'size' });
      expect(new TextEncoder().encode(JSON.stringify(r)).length).toBeLessThan(1_000_000);
    }
  });
  it('names the deepest line that failed', () => {
    const r = run('def f(d):\n    return d["x"]\n\nf({"x": 1})\nf({})');
    expect(r.ending).toEqual({ kind: 'error', message: "KeyError: 'x'", line: 2 });
  });
  it('carries on after a caught error', () => {
    const r = run('try:\n    int("x")\nexcept ValueError:\n    ok = True\nprint(ok)');
    expect(r.output).toEqual(['True']);
    expect(r.ending.kind).toBe('finished');
  });
  it('reports a syntax error with its line', () => {
    expect(run('a = 1\nif a\n  pass').ending).toMatchObject({ kind: 'error', line: 2 });
  });
  it('stops endless loops, even ones that catch everything', () => {
    expect(run('while True:\n    pass').ending).toEqual({ kind: 'stopped', reason: 'steps' });
    expect(run('while True:\n    try:\n        1/0\n    except Exception:\n        pass').ending.kind).toBe('stopped');
  });
  it('starts every run clean', () => {
    run('left_over = 1');
    expect(run('print(left_over)').ending).toMatchObject({ kind: 'error', line: 1 });
  });
  it('runs classes, generators and the standard library', () => {
    const r = run('from collections import Counter\nclass P:\n    def __init__(self, n):\n        self.n = n\n    def __repr__(self):\n        return f"P({self.n})"\np = P(1)\nprint(p, sum(x for x in range(3)), Counter("aab")["a"], end="!")');
    expect(r.output).toEqual(['P(1) 3 2!']);
    expect(r.steps.at(-1)?.values.p?.text).toBe('P(n=1)');
    expect(r.ending).toEqual({ kind: 'finished' });
  });
  it('explains that input is not available', () => {
    expect(run('n = input()').ending).toMatchObject({ kind: 'error', line: 1 });
  });

  it('knows the caller, and when two names share a list', () => {
    const r = run('def add(items):\n    items.append(1)\n\nana = []\nben = ana\nadd(ben)');
    const at = r.steps.findIndex((s) => s.fn === 'add');
    const above = callers(r, at);
    expect(above.map((c) => [c.fn, c.line])).toEqual([[null, 6]]);
    expect(sharedNames(r.steps[at]!, above)('items')).toEqual(['ana', 'ben']);
  });

  it('never runs the program\'s own methods to show a value', () => {
    const r = run(`class Counter:
    def __init__(self):
        self.n = 0
    def __repr__(self):
        self.n += 1
        print("ran")
        return "x"
    def __lt__(self, other):
        print("ran")
        return True
    __hash__ = object.__hash__
c = Counter()
held = [c, {"k": c}, {c, Counter()}]
from collections import deque, defaultdict
more = (deque([c]), defaultdict(list, a=[c]))
print(c.n)`);
    expect(r.ending).toEqual({ kind: 'finished' });
    expect(r.output).toEqual(['0']);
    expect(r.steps.at(-1)!.values.held!.text).toBe('[Counter(n=0), {\'k\': Counter(n=0)}, {Counter(n=0), Counter(n=0)}]');
  });

  it('shows everyday values the way Python does', () => {
    const r = run(`from dataclasses import dataclass
from enum import Enum, IntEnum
from collections import namedtuple, Counter, OrderedDict, deque
from decimal import Decimal
import datetime
class Color(Enum):
    RED = 1
class Size(IntEnum):
    BIG = 2
@dataclass
class P:
    x: int
    y: str = "a"
class S:
    __slots__ = ("a",)
    def __init__(self): self.a = 1
Pair = namedtuple("Pair", "l r")
v = [P(1), S(), Color.RED, Size.BIG, Pair(1, 2), Counter("aab"), OrderedDict(b=1, a=2)]
w = [(1,), (), set(), {3, 1, 20}, frozenset({1}), {"b": 1, "a": 2}, deque([1]), Decimal("1.5"), datetime.date(2026, 1, 2), range(3), None, True, -1.5, b"x"]
loop = []
loop.append(loop)`);
    expect(r.ending).toEqual({ kind: 'finished' });
    const last = r.steps.at(-1)!.values;
    expect(last.v!.text).toBe("[P(x=1, y='a'), S(a=1), Color.RED, Size.BIG, Pair(l=1, r=2), Counter({'a': 2, 'b': 1}), OrderedDict({'b': 1, 'a': 2})]");
    expect(last.w!.text).toBe("[(1,), (), set(), {1, 3, 20}, frozenset({1}), {'b': 1, 'a': 2}, deque([1]), Decimal('1.5'), datetime.date(2026, 1, 2), range(0, 3), None, True, -1.5, b'x']");
    expect(last.loop!.text).toBe('[[[[[...]]]]]');
  });

  it('shows a last line that has no line break', () => {
    const r = run('print("a")\nprint("b", end="")');
    expect(r.output).toEqual(['a', 'b']);
    expect(r.steps.map((s) => s.printed)).toEqual([1, 2]);
  });

  it('says why a package is missing', () => {
    expect(run('import numpy').ending).toMatchObject({ line: 1, message: expect.stringContaining('standard library, but no other packages') });
  });
});
