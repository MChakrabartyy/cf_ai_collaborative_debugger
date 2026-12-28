import { held } from './explain';
import type { Recording, RecordedValue, Step } from './trace';

/** Something the built-in checks noticed. They read recorded steps and use no AI. */
export interface Finding {
  rule:
    | 'kind-changed'
    | 'not-a-number'
    | 'became-nothing'
    | 'same-object'
    | 'kept-from-last-call'
    | 'sorted-as-text'
    | 'zero-is-false'
    | 'missing-await'
    | 'changed-while-looping'
    | 'rounding'
    | 'stuck-loop';
  /** Index into recording.steps. */
  step: number;
  text: string;
}

const plain = (v: RecordedValue) => (v.text.length > 60 ? `${v.text.slice(0, 59)}…` : v.text);
const holds = (v: RecordedValue) => v.kind === 'list' || v.kind === 'object';
const isPromise = (v?: RecordedValue) => v?.text === 'Promise' || !!v?.text.startsWith('<coroutine object');

/** Decimals that ended up next to a round number, such as 0.30000000000000004. */
const isRounded = (v: RecordedValue) => /^-?\d+\.\d+$/.test(v.text) && /(0{8}|9{8})\d/.test(v.text.slice(v.text.indexOf('.')));

/**
 * Runs every check and returns at most one finding per rule and name, in step order.
 * Anyone can send a run to a room, so its names never become part of a pattern,
 * and the code is read once up front instead of once for each value.
 */
export function check({ steps, ending, source, language }: Recording): Finding[] {
  const code = readCode(source);
  const found = new Map<string, Finding>();
  const add = (rule: Finding['rule'], key: string, step: number, text: string) => {
    if (!found.has(`${rule} ${key}`)) found.set(`${rule} ${key}`, { rule, step, text });
  };

  /** The last step seen in each call, and the last step of each function's last call. */
  const last = new Map<number, Step>();
  const lastCall = new Map<string, Step>();

  steps.forEach((step, i) => {
    const before = last.get(step.frame);
    const line = code[step.line - 1] ?? NO_LINE;

    for (const [name, now] of Object.entries(step.values)) {
      const was = held(before, name);
      const changed = was && was.text !== now.text;

      if (now.text === 'NaN' || now.text === 'nan') {
        if (was?.text !== now.text) {
          add('not-a-number', name, i, `${name} stopped being a number here.${was ? ` It was ${plain(was)} one step before.` : ''}`);
        }
      } else if (changed && was.kind === 'number' && now.kind === 'text') {
        add('kind-changed', name, i, `${name} was the number ${plain(was)} and became the text ${plain(now)}. Adding text to a number joins them.`);
      } else if (changed && holds(was) && now.kind === 'nothing') {
        add('became-nothing', name, i, `${name} held ${plain(was)} and now holds ${now.text}. The call on this line gives nothing back.`);
      }

      if (isPromise(now) && !isPromise(was)) {
        if (code.readFrom.get(name)?.some((n) => n !== step.line)) add('missing-await', name, i, `${name} holds a promise, not its result. The code reads from it later without await.`);
      }

      if (now.kind === 'number' && isRounded(now) && !(was && isRounded(was))) {
        add('rounding', name, i, `${name} is ${now.text}. Decimals like 0.1 are not stored exactly, so the error grows.`);
      }

      if (changed && was.kind === 'list' && sortedAsText(was.text, now.text)) {
        add('sorted-as-text', name, i, `${name} was sorted as text, so ${plain(now)} is not in number order.`);
      }

      if (changed && was.kind === 'list' && loopsOver(code, step.line, name) && count(now.text) !== count(was.text)) {
        add('changed-while-looping', name, i, `${name} changed length inside the loop that is reading it, so the loop will skip or repeat an item.`);
      }
    }

    // Two names that change together, although the line only mentions one.
    if (before) {
      const moved = Object.entries(step.values).filter(([name, now]) => {
        const was = held(before, name);
        return was && holds(now) && holds(was) && was.text !== now.text;
      });
      for (const [a, now] of moved) {
        if (now.ref === undefined || !line.words.has(a)) continue;
        const other = moved.find(([b, v]) => b !== a && v.ref === now.ref);
        if (other && !line.words.has(other[0])) {
          add('same-object', [a, other[0]].sort().join(), i, `${a} and ${other[0]} are the same ${now.kind}. This line names only ${a}, but both changed.`);
        }
      }
    }

    // A default value that still holds what the last call put in it.
    if (language === 'python' && step.fn && !before) {
      const earlier = lastCall.get(step.fn);
      for (const [name, now] of Object.entries(step.values)) {
        const old = held(earlier, name);
        const isDefault = code.defaults.has(`${step.fn} ${name}`);
        if (old && isDefault && old.text.length > 2 && now.text.startsWith(old.text.slice(0, -1))) {
          add('kept-from-last-call', name, i, `${name} still holds ${plain(old)} from the last call. A default list is made once and shared by every call.`);
        }
      }
    }

    if (step.event === 'test' && step.result && (step.result.text === '0' || step.result.text === '""')) {
      if (/^\s*(\}\s*else\s*)?if\b/.test(line.text) && !/[%<>=!]=?/.test(line.text)) {
        add('zero-is-false', String(step.line), i, `This test came out as ${step.result.text}, which counts as false. If ${step.result.text} is a real value here, test for undefined instead.`);
      }
    }

    last.set(step.frame, step);
    if (step.fn) lastCall.set(step.fn, step);
  });

  if (ending.kind === 'stopped' && ending.reason === 'steps') stuck(steps, code, add);
  return [...found.values()].sort((a, b) => a.step - b.step);
}

/** An endless loop whose condition reads names that never change. */
function stuck(steps: Step[], code: Code, add: (r: Finding['rule'], k: string, s: number, t: string) => void) {
  const end = steps.at(-1)!;
  const visits = new Map<number, number>();
  for (const s of steps.slice(-500)) visits.set(s.line, (visits.get(s.line) ?? 0) + 1);
  const loops = [...visits.keys()].sort((a, b) => a - b).filter((line) => /^\s*(\}\s*)?while\b/.test(code[line - 1]?.text ?? ''));
  for (const line of loops.slice(0, 10)) {
    const { words } = code[line - 1]!;
    const names = Object.keys(end.values).filter((name) => words.has(name));
    const first = steps.findIndex((s) => s.line === line && s.frame === end.frame);
    const frozen = names.filter((name) =>
      steps.slice(first).every((s) => s.frame !== end.frame || held(s, name)?.text === held(end, name)?.text),
    );
    if (names.length > 0 && frozen.length === names.length) {
      // Point at the end of the first trip round, where a change was due.
      const again = steps.findIndex((s, i) => i > first && s.line === line && s.frame === end.frame);
      const step = Math.max(first, again - 1);
      add('stuck-loop', String(line), step, `The loop on line ${line} goes round again, but ${frozen.join(' and ')} did not change. It will never end.`);
      return;
    }
  }
}

function numbers(text: string): number[] | null {
  if (!/^\[-?[\d.]+(, -?[\d.]+)+\]$/.test(text)) return null;
  return text.slice(1, -1).split(', ').map(Number);
}

function sortedAsText(was: string, now: string): boolean {
  const a = numbers(was);
  const b = numbers(now);
  if (!a || !b || a.length !== b.length) return false;
  const asText = [...a].map(String).sort().join();
  const asNumbers = [...a].sort((x, y) => x - y).join();
  return b.join() === asText && asText !== asNumbers;
}

const count = (text: string) => (text === '[]' ? 0 : text.split(', ').length);

interface Line {
  text: string;
  /** Names on this line, except those after a dot. */
  words: Set<string>;
  /** What a for loop that starts here reads from. */
  loopsOver: Set<string>;
  /** The nearest line above with a smaller indent, or -1. */
  inside: number;
}
type Code = Line[] & {
  /** Lines that read something from a name without awaiting it there, at most two for each name. */
  readFrom: Map<string, number[]>;
  /** `function name` for each Python default that is a list or a dict. */
  defaults: Set<string>;
};

const NO_LINE: Line = { text: '', words: new Set(), loopsOver: new Set(), inside: -1 };
/** Nobody reads a longer line, and patterns get slow on one. */
const MAX_LINE = 500;
const NAME = '[\\p{L}\\p{N}_$]+';
const all = (text: string, pattern: string) => [...text.matchAll(new RegExp(pattern, 'gu'))].map((m) => m[1]!);

function readCode(source: string): Code {
  const code: Code = Object.assign([], { readFrom: new Map(), defaults: new Set<string>() });
  const open: { indent: number; at: number }[] = [];
  source.split('\n').forEach((whole, at) => {
    const text = whole.slice(0, MAX_LINE);
    const loop = text.search(/\bfor\b/);
    const line: Line = {
      text,
      words: new Set(all(text, `(?<![\\p{L}\\p{N}_$.])(${NAME})`)),
      loopsOver: new Set(loop < 0 ? [] : all(text.slice(loop), `\\b(?:in|of) (${NAME})\\s*[:)]`)),
      inside: -1,
    };
    if (text.trim()) {
      const indent = text.length - text.trimStart().length;
      while (open.length > 0 && open.at(-1)!.indent >= indent) open.pop();
      line.inside = open.at(-1)?.at ?? -1;
      open.push({ indent, at });
    }
    const awaited = new Set(all(text, `await (${NAME})`));
    for (const name of new Set(all(text, `(?<![\\p{L}\\p{N}_$])(${NAME})\\.`))) {
      const seen = code.readFrom.get(name) ?? [];
      if (!awaited.has(name) && seen.length < 2) code.readFrom.set(name, [...seen, at + 1]);
    }
    const def = text.match(new RegExp(`def (${NAME})\\((.*)$`, 'u'));
    if (def) for (const name of all(def[2]!, `(?<![\\p{L}\\p{N}_$])(${NAME})\\s*(?::[^=,]+)?=\\s*[\\[{]`)) code.defaults.add(`${def[1]} ${name}`);
    code.push(line);
  });
  return code;
}

/** Whether this line sits inside `for x in name:` or `for (const x of name)`. */
function loopsOver(code: Code, line: number, name: string): boolean {
  for (let at = code[line - 1]?.inside ?? -1; at >= 0; at = code[at]!.inside) {
    if (code[at]!.loopsOver.has(name)) return true;
  }
  return false;
}
