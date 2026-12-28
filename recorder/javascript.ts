import {
  MAX_RUN_BYTES,
  MAX_RUN_MS,
  MAX_STEPS,
  type Call,
  type Ending,
  type RecordedValue,
  type Recording,
  type Step,
  type StepEvent,
} from '../shared/trace';
import { transform } from 'sucrase';
import { clip, isProxy, noted, NotedProxy, printed, record } from './inspect';
import { instrument, UnsupportedCode } from './instrument';

type Readers = Record<string, () => unknown>;
type StopReason = Extract<Ending, { kind: 'stopped' }>['reason'];

const MAX_PRINTED_LENGTH = 2_000;
/** How many bytes this takes up in the saved recording. For text, the quotes are left out. */
const bytes = new TextEncoder();
const cost = (part: string | Step) => bytes.encode(JSON.stringify(part)).length - 2;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

// Taken now, so code that replaces these cannot confuse the recorder.
const now = Date.now.bind(Date);
const later = globalThis.setTimeout.bind(globalThis);
const cancel = globalThis.clearTimeout.bind(globalThis);
const NativeProxy = Proxy;

class Stopped extends Error {}

class Recorder {
  steps: Step[] = [];
  calls: Record<number, Call> = {};
  output: string[] = [];
  stopped: StopReason | null = null;
  readonly root: Frame;
  current: Frame;
  /** Nothing in the program is calling right now: a timer or a promise is. */
  outside = false;
  frames = 0;
  thrown: { error: unknown; line: number } | null = null;
  private readonly refs = new WeakMap<object, number>();
  private seen = 0;
  private size = 0;
  private readonly deadline: number;

  constructor(limitMs: number) {
    this.deadline = now() + limitMs;
    this.root = this.current = new Frame(this, null, 0, null);
  }

  /** The next call will come from the event loop. */
  leave(): void {
    this.current = this.root;
    this.outside = true;
  }

  stop(reason: StopReason): never {
    this.stopped ??= reason;
    throw new Stopped('The run was stopped.');
  }

  check(): void {
    if (this.stopped) this.stop(this.stopped);
    if (now() > this.deadline) this.stop('time');
  }

  grow(by: number): void {
    this.size += by;
    if (this.size > MAX_RUN_BYTES * 0.8) this.stop('size');
  }

  /** A value as it is now, with a number that says which list or object it is. */
  record(value: unknown): RecordedValue {
    const shown = record(value);
    if (shown.kind !== 'list' && shown.kind !== 'object') return shown;
    let ref = this.refs.get(value as object);
    if (ref === undefined) this.refs.set(value as object, (ref = ++this.seen));
    return { ...shown, ref };
  }

  print(args: unknown[]): void {
    this.check();
    const text = clip(args.map(printed).join(' '), MAX_PRINTED_LENGTH);
    this.grow(cost(text) + 4);
    this.output.push(text);
  }
}

/** One entry of the call stack. It never changes, so later calls cannot rewrite how an earlier one came about. */
interface Cause {
  id: number;
  frame: number;
  fn: string | null;
  above: Cause | null;
  line: number | null;
}

class Frame {
  private line = 0;
  /** True once an await has given control away. Then nobody waits for this call to return. */
  private paused = false;
  /** Who gets control back. For a generator that is whoever asked for the next value, each time anew. */
  private back: Frame | null;
  private yielded = false;
  readonly id: number;
  private cause: Cause;

  constructor(
    private readonly run: Recorder,
    readonly fn: string | null,
    private depth: number,
    caller: Frame | null,
  ) {
    this.id = run.frames++;
    this.back = caller;
    this.cause = this.causedBy(this.id, caller);
  }

  /** The line that is running now. Setting it also says that this call is the one running. */
  set l(line: number) {
    this.line = line;
    this.resume();
  }
  get l(): number {
    return this.line;
  }

  private causedBy(id: number, caller: Frame | null): Cause {
    return { id, frame: this.id, fn: this.fn, above: caller?.cause ?? null, line: this.run.outside ? null : caller?.line || null };
  }

  private resume(): void {
    // An async generator can also carry on by itself, for a value that was asked for earlier.
    const asked = this.yielded && !(this.paused && this.run.outside);
    this.yielded = false;
    if (asked) {
      this.paused = false;
      const by = (this.back = this.run.current);
      const cause = this.causedBy(this.run.frames, by);
      if (cause.above !== this.cause.above || cause.line !== this.cause.line) {
        this.run.frames++;
        this.cause = cause;
        this.depth = by.depth + 1;
      }
    }
    this.run.current = this;
    this.run.outside = false;
  }

  /** Just before an await gives control away. */
  w<T>(value: T): T {
    this.exit();
    this.paused = true;
    return value;
  }

  /** Just before a yield, which always goes back to whoever asked for the value. */
  y<T>(value: T): T {
    if (this.back) this.run.current = this.back;
    this.yielded = true;
    return value;
  }

  /** Just before a yield in an async generator, which waits as an await does and is then asked as a generator is. */
  wy<T>(value: T): T {
    this.w(value);
    this.yielded = true;
    return value;
  }

  /** Stands in for what a `yield*` or `for await` goes through, and gives control away at each of its pauses. */
  d(inner: any, pause: 'w' | 'y' | 'wy'): unknown {
    const isAsync = pause !== 'y';
    let key: typeof Symbol.iterator | typeof Symbol.asyncIterator = Symbol.iterator;
    let make = isAsync ? inner?.[Symbol.asyncIterator] : null;
    if (make != null) key = Symbol.asyncIterator;
    else make = inner?.[key];
    if (typeof make !== 'function') return inner; // The language has its own error for this.
    const from = make.call(inner);
    const { next } = Object(from);
    const pass = (step: unknown) => (...args: unknown[]) => {
      this.resume();
      const result = (step as (...args: unknown[]) => any).apply(from, args);
      if (pause !== 'y') return this[pause](result);
      if (Object(result) !== result) return result;
      const done = isProxy(result) ? undefined : Object.getOwnPropertyDescriptor(result, 'done');
      if (done && 'value' in done) return done.value ? result : this.y(result);
      // Reading it here could run the program's own code once too often, so wait until it is read.
      let asked = false;
      // It stands in front of an empty object, because a proxy also inspects what it stands in front of.
      const handler: ProxyHandler<object> = {
        get: (_, name) => {
          const value = Reflect.get(result, name);
          if (name === 'done' && !asked) {
            asked = true;
            if (!value) this.y(value);
          }
          return value;
        },
        set: (_, name, value) => Reflect.set(result, name, value),
        has: (_, name) => Reflect.has(result, name),
        ownKeys: () => Reflect.ownKeys(result),
        getPrototypeOf: () => Reflect.getPrototypeOf(result),
        getOwnPropertyDescriptor: (_, name) => Reflect.getOwnPropertyDescriptor(result, name),
        defineProperty: (_, name, how) => Reflect.defineProperty(result, name, how),
        deleteProperty: (_, name) => Reflect.deleteProperty(result, name),
      };
      const watched = new NativeProxy({}, handler);
      return noted(watched, result);
    };
    const optional = (step: unknown) => (step == null ? undefined : pass(step));
    return {
      [key]() {
        return this;
      },
      next: pass(next),
      get return() {
        return optional(from.return);
      },
      get throw() {
        return optional(from.throw);
      },
    };
  }

  /** Back from an await or a yield. */
  r<T>(value: T): T {
    this.resume();
    return value;
  }

  /** Lists this call and everything that led to it. Calls without a step are left out. */
  private list(): void {
    const { calls } = this.run;
    for (let c: Cause | null = this.cause; c && !calls[c.id]; c = c.above) {
      calls[c.id] = { fn: c.fn, caller: c.above?.id ?? null, line: c.line, ...(c.id === c.frame ? {} : { frame: c.frame }) };
      this.run.grow(75 + cost(c.fn ?? ''));
    }
  }

  enter(fn: string, line: number): Frame {
    this.run.check();
    const frame = new Frame(this.run, fn, this.run.current.depth + 1, this.run.current);
    frame.l = line;
    return frame;
  }

  n<T extends object>(fn: T, name: string): T {
    return Object.defineProperty(fn, 'name', { value: name, configurable: true });
  }

  exit(): void {
    if (this.yielded) return; // Ended from outside, so that caller already has control.
    if (this.paused) this.run.leave();
    else if (this.back) this.run.current = this.back;
  }

  /** A throw is a new start for an error, even if the program handled the same one before. */
  t<T>(error: T): T {
    if (this.run.thrown?.error === error) this.run.thrown = null;
    return error;
  }

  /** Remembers where an error first came from, on its way out. */
  fail(error: unknown): unknown {
    if (this.run.thrown?.error !== error) this.run.thrown = { error, line: this.l };
    return error;
  }

  s(line: number, readers: Readers, event: StepEvent, result?: RecordedValue): void {
    const { run } = this;
    run.check();
    if (run.steps.length >= MAX_STEPS) run.stop('steps');
    this.resume();
    this.list();
    const values: Step['values'] = Object.create(null);
    for (const name of Object.keys(readers)) {
      let value: unknown;
      try {
        value = readers[name]!();
      } catch {
        continue; // Declared further down, so it has no value yet.
      }
      if (typeof value === 'function' || value === globalThis) continue;
      values[name] = run.record(value);
    }
    const step: Step = {
      line,
      event,
      fn: this.fn,
      frame: this.id,
      ...(this.cause.id === this.id ? {} : { call: this.cause.id }),
      depth: this.depth,
      values,
      ...(result ? { result } : {}),
      printed: run.output.length,
    };
    run.grow(cost(step) + 3);
    run.steps.push(step);
  }

  v<T>(line: number, value: T, readers: Readers, event: StepEvent): T {
    this.s(line, readers, event, this.run.record(value));
    return value;
  }
}

/** A browser reports a promise that failed with nobody listening a moment after it happened, not at once. */
const LAST_WAIT_MS = 25;

/** Timers that the recorder can wait for and switch off. */
class Timers {
  private readonly live = new Map<number, ReturnType<typeof setTimeout>>();
  private next = 1;
  private idle: (() => void) | null = null;

  constructor(
    private readonly onTick: () => void,
    private readonly onError: (error: unknown) => void,
  ) {}

  set = (fn: unknown, ms: unknown, repeat: boolean, args: unknown[]): number => {
    if (typeof fn !== 'function') throw new TypeError('A timer needs a function to call.');
    const id = this.next++;
    const start = () => this.live.set(id, later(tick, Number(ms) || 0));
    const tick = () => {
      this.onTick();
      try {
        Reflect.apply(fn, globalThis, args); // As a browser does, also in strict code.
      } catch (error) {
        this.onError(error);
        return;
      }
      if (repeat && this.live.has(id)) start();
      else this.clear(id);
    };
    start();
    return id;
  };

  clear = (id: unknown): void => {
    cancel(this.live.get(id as number));
    this.live.delete(id as number);
    if (this.live.size === 0) this.idle?.();
  };

  /** Resolves once no timer is waiting, including timers set by other timers, and everything they awaited has run. */
  async settle(): Promise<void> {
    do {
      if (this.live.size > 0) await new Promise<void>((done) => (this.idle = done));
      await new Promise<void>((done) => later(done, LAST_WAIT_MS));
    } while (this.live.size > 0);
  }

  clearAll(): void {
    for (const timer of this.live.values()) cancel(timer);
    this.live.clear();
  }
}

/** With a scope, such as the global object of a worker, timers and output that go through it are followed too. */
export async function recordJavaScript(source: string, limitMs = MAX_RUN_MS, scope: object = {}): Promise<Recording> {
  const done = (ending: Ending, run?: Recorder): Recording => ({
    language: 'javascript',
    source,
    steps: run?.steps ?? [],
    calls: run?.calls ?? {},
    output: run?.output ?? [],
    ending,
  });

  let program: (...args: unknown[]) => Promise<void>;
  try {
    const { code, me } = instrumentEither(source);
    program = new AsyncFunction(
      me,
      'console',
      'setTimeout',
      'setInterval',
      'clearTimeout',
      'clearInterval',
      'Proxy',
      `"use strict";try{${code}\n}catch(${me}e){throw ${me}.fail(${me}e)}`,
    );
  } catch (error) {
    return done(unreadable(error));
  }

  const run = new Recorder(limitMs);
  let failRun: (error: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => (failRun = reject));
  failed.catch(() => {});
  const timers = new Timers(() => run.leave(), (error) => failRun(error));
  const print = (...args: unknown[]) => run.print(args);
  const console = {
    log: print,
    info: print,
    debug: print,
    warn: print,
    error: print,
    table: print,
    assert: (ok: unknown, ...args: unknown[]) => {
      if (!ok) run.print(['Assertion failed:', ...args]);
    },
  };

  const setTimer = (fn: unknown, ms: unknown, ...args: unknown[]) => timers.set(fn, ms, false, args);
  const setRepeating = (fn: unknown, ms: unknown, ...args: unknown[]) => timers.set(fn, ms, true, args);
  // The program may also reach these as globalThis.setTimeout or self.console.
  const replaced = { console, setTimeout: setTimer, setInterval: setRepeating, clearTimeout: timers.clear, clearInterval: timers.clear, Proxy: NotedProxy };
  const before = Object.keys(replaced).map((name) => [name, Object.getOwnPropertyDescriptor(scope, name)] as const);
  for (const [name, value] of Object.entries(replaced)) {
    Object.defineProperty(scope, name, { value, writable: true, configurable: true, enumerable: true });
  }

  const onRejection = (event: Event) => {
    event.preventDefault();
    failRun((event as PromiseRejectionEvent).reason);
  };
  // An error in a queueMicrotask callback arrives here, because no promise carries it.
  const onError = (event: Event) => {
    event.preventDefault();
    failRun((event as ErrorEvent).error);
  };
  const events = globalThis as unknown as Partial<EventTarget>;
  events.addEventListener?.('unhandledrejection', onRejection);
  events.addEventListener?.('error', onError);

  let clock: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    clock = later(() => {
      run.stopped ??= 'time';
      reject(new Stopped());
    }, limitMs);
  });

  try {
    const finished = program(
      run.current,
      console,
      setTimer,
      setRepeating,
      timers.clear,
      timers.clear,
      NotedProxy,
    ).then(() => timers.settle());
    await Promise.race([finished, failed, expired]);
    return done(run.stopped ? { kind: 'stopped', reason: run.stopped } : { kind: 'finished' }, run);
  } catch (error) {
    if (run.stopped) return done({ kind: 'stopped', reason: run.stopped }, run);
    const from = run.thrown;
    const line = from && from.error === error ? from.line || null : null;
    return done({ kind: 'error', message: describe(error), line }, run);
  } finally {
    cancel(clock);
    timers.clearAll();
    for (const [name, was] of before) if (was) Object.defineProperty(scope, name, was);
    // Anything still waiting on a promise stops at its next step.
    run.stopped ??= 'time';
    events.removeEventListener?.('unhandledrejection', onRejection);
    events.removeEventListener?.('error', onError);
  }
}

function describe(error: unknown): string {
  try {
    if (error instanceof Error) return clip(`${error.name}: ${error.message}`, 500);
  } catch {
    // The program gave this error a name or message that cannot be read as text.
  }
  return clip(`Threw ${printed(error)}`, 500);
}

/** TypeScript is accepted too: its types are removed, and every line keeps its number. */
function instrumentEither(source: string): ReturnType<typeof instrument> {
  try {
    return instrument(source);
  } catch (error) {
    if (error instanceof UnsupportedCode) throw error;
    let plain: string;
    try {
      plain = transform(source, { transforms: ['typescript'], disableESTransforms: true, keepUnusedImports: true }).code;
    } catch (typed) {
      // Neither can read it. Whichever got further is closer to the real mistake.
      const loc = (typed as { loc?: { line: number } }).loc;
      throw loc && loc.line > ((error as { loc?: { line: number } }).loc?.line ?? 0)
        ? { message: (typed as Error).message.replace(/^Error transforming [^:]*: /, ''), loc }
        : error;
    }
    return instrument(plain);
  }
}

function unreadable(error: unknown): Ending {
  if (error instanceof UnsupportedCode) {
    return { kind: 'error', message: error.message, line: error.line };
  }
  const { message, loc } = error as { message: string; loc?: { line: number } };
  return {
    kind: 'error',
    message: `SyntaxError: ${message.replace(/ \(\d+:\d+\)$/, '')}`,
    line: loc?.line ?? null,
  };
}
