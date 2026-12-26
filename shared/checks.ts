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

/** Runs every check and returns at most one finding per rule and name, in step order. */
export function check({ steps, ending, source, language }: Recording): Finding[] {
  const lines = source.split('\n');
  const found = new Map<string, Finding>();
  const add = (rule: Finding['rule'], key: string, step: number, text: string) => {
    if (!found.has(`${rule} ${key}`)) found.set(`${rule} ${key}`, { rule, step, text });
  };

  /** The last step seen in each call, and the last step of each function's last call. */
  const last = new Map<number, Step>();
  const lastCall = new Map<string, Step>();

  steps.forEach((step, i) => {
    const before = last.get(step.frame);
    const code = lines[step.line - 1] ?? '';

    for (const [name, now] of Object.entries(step.values)) {
      const was = before?.values[name];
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
        const used = lines.some((l, n) => n + 1 !== step.line && l.includes(`${name}.`) && !l.includes(`await ${name}`));
        if (used) add('missing-await', name, i, `${name} holds a promise, not its result. The code reads from it later without await.`);
      }

      if (now.kind === 'number' && /\.\d*(0{8,}|9{8,})\d+$/.test(now.text) && !(was && /(0{8,}|9{8,})\d+$/.test(was.text))) {
        add('rounding', name, i, `${name} is ${now.text}. Decimals like 0.1 are not stored exactly, so the error grows.`);
      }

      if (changed && was.kind === 'list' && sortedAsText(was.text, now.text)) {
        add('sorted-as-text', name, i, `${name} was sorted as text, so ${plain(now)} is not in number order.`);
      }

      if (changed && was.kind === 'list' && loopsOver(lines, step.line, name) && count(now.text) !== count(was.text)) {
        add('changed-while-looping', name, i, `${name} changed length inside the loop that is reading it, so the loop will skip or repeat an item.`);
      }
    }

    // Two names that change together, although the line only mentions one.
    if (before) {
      const moved = Object.entries(step.values).filter(([name, now]) => {
        const was = before.values[name];
        return was && holds(now) && holds(was) && was.text !== now.text;
      });
      for (const [a, now] of moved) {
        const other = moved.find(([b, v]) => b !== a && v.text === now.text && before.values[b]!.text === before.values[a]!.text);
        if (other && mentions(code, a) && !mentions(code, other[0])) {
          add('same-object', [a, other[0]].sort().join(), i, `${a} and ${other[0]} are the same ${now.kind}. This line names only ${a}, but both changed.`);
        }
      }
    }

    // A default value that still holds what the last call put in it.
    if (language === 'python' && step.fn && !before) {
      const earlier = lastCall.get(step.fn);
      for (const [name, now] of Object.entries(step.values)) {
        const old = earlier?.values[name];
        const isDefault = new RegExp(`def ${step.fn}\\(.*\\b${name}\\s*(:[^=,]+)?=\\s*[\\[{]`).test(source);
        if (old && isDefault && old.text.length > 2 && now.text.startsWith(old.text.slice(0, -1))) {
          add('kept-from-last-call', name, i, `${name} still holds ${plain(old)} from the last call. A default list is made once and shared by every call.`);
        }
      }
    }

    if (step.event === 'test' && step.result && (step.result.text === '0' || step.result.text === '""')) {
      if (/^\s*(\}\s*else\s*)?if\b/.test(code) && !/[%<>=!]=?/.test(code)) {
        add('zero-is-false', String(step.line), i, `This test came out as ${step.result.text}, which counts as false. If ${step.result.text} is a real value here, test for undefined instead.`);
      }
    }

    last.set(step.frame, step);
    if (step.fn) lastCall.set(step.fn, step);
  });

  if (ending.kind === 'stopped' && ending.reason === 'steps') stuck(steps, lines, add);
  return [...found.values()].sort((a, b) => a.step - b.step);
}

/** An endless loop whose condition reads names that never change. */
function stuck(steps: Step[], lines: string[], add: (r: Finding['rule'], k: string, s: number, t: string) => void) {
  const end = steps.at(-1)!;
  const visits = new Map<number, number>();
  for (const s of steps.slice(-500)) visits.set(s.line, (visits.get(s.line) ?? 0) + 1);
  for (const [line] of [...visits].sort((a, b) => a[0] - b[0])) {
    const head = lines[line - 1] ?? '';
    if (!/^\s*(\}\s*)?while\b/.test(head)) continue;
    const names = Object.keys(end.values).filter((name) => mentions(head, name));
    const first = steps.findIndex((s) => s.line === line && s.frame === end.frame);
    const frozen = names.filter((name) =>
      steps.slice(first).every((s) => s.frame !== end.frame || s.values[name]?.text === end.values[name]?.text),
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

const mentions = (code: string, name: string) =>
  new RegExp(`(^|[^\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(code);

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

/** Whether this line sits inside `for x in name:` or `for (const x of name)`. */
function loopsOver(lines: string[], line: number, name: string): boolean {
  const indent = (l: string) => l.length - l.trimStart().length;
  let level = indent(lines[line - 1] ?? '');
  for (let n = line - 2; n >= 0; n--) {
    const l = lines[n]!;
    if (!l.trim() || indent(l) >= level) continue;
    level = indent(l);
    if (new RegExp(`\\bfor\\b.*\\b(in|of) ${name.replace(/\$/g, '\\$')}\\s*[:)]`).test(l)) return true;
  }
  return false;
}
