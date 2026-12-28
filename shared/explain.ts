import type { RecordedValue, Recording, Run, Step } from './trace';

/** For each step, the step before it in the same call, or -1. */
export function previousSteps(steps: Step[]): number[] {
  const last = new Map<number, number>();
  return steps.map((step, i) => {
    const before = last.get(step.frame) ?? -1;
    last.set(step.frame, i);
    return before;
  });
}

export interface Changed {
  name: string;
  was: RecordedValue | null;
  now: RecordedValue;
}

export function changedAt(steps: Step[], previous: number[], i: number): Changed[] {
  const step = steps[i];
  if (!step) return [];
  const before = steps[previous[i]!];
  return Object.entries(step.values)
    .filter(([name, now]) => before?.values[name]?.text !== now.text)
    .map(([name, now]) => ({ name, was: before?.values[name] ?? null, now }));
}

/** One line that says what a step did, such as `sum became "1228"`. */
export function describeStep(steps: Step[], previous: number[], i: number): string {
  const step = steps[i]!;
  if (step.event === 'return') return `${step.fn ?? 'It'} returned ${step.result?.text ?? 'nothing'}`;
  if (step.event === 'test') return `The test was ${step.result?.text}`;
  const changed = changedAt(steps, previous, i);
  // A first step in a call also lists what the call was given. Name what is new last.
  const main = changed.at(-1);
  const before = steps[i - 1];
  if (step.event !== 'loop' && before && step.printed > before.printed) return 'Printed a line';
  if (!main) return i === 0 && step.printed > 0 ? 'Printed a line' : 'No value changed';
  const more = changed.length > 1 && main.was ? ` and ${changed.length - 1} more changed` : '';
  return `${main.name} ${main.was ? 'became' : 'is'} ${main.now.text}${more}`;
}

export interface Caller {
  frame: number;
  fn: string | null;
  /** The line that made the call. */
  line: number | null;
  /** What the caller held while it waits. Null if it had no step yet. */
  values: Step['values'] | null;
}

/** The calls that led to step i, the nearest first. */
export function callers({ steps, calls = {} }: Recording, i: number): Caller[] {
  const found: Caller[] = [];
  let call = calls[steps[i]!.call ?? steps[i]!.frame];
  // The length check guards against a run from the API whose calls go in a circle.
  while (call && call.caller !== null && found.length < 1_000) {
    const { caller, line } = call;
    call = calls[caller];
    const frame = call?.frame ?? caller;
    let at = i;
    while (at >= 0 && steps[at]!.frame !== frame) at--;
    found.push({ frame, fn: call?.fn ?? null, line, values: steps[at]?.values ?? null });
  }
  return found;
}

export interface Moment {
  step: number;
  value: RecordedValue;
}

/** Each step where a name got a new value, within the call that step i belongs to. */
export function historyOf(steps: Step[], i: number, name: string): Moment[] {
  const found: Moment[] = [];
  steps.forEach((step, at) => {
    const value = step.values[name];
    if (step.frame === steps[i]!.frame && value && value.text !== found.at(-1)?.value.text) found.push({ step: at, value });
  });
  return found;
}

/** Other names for the same list or object, here and in the calls that led here. */
export function alsoKnownAs(step: Step, above: Caller[], name: string): string[] {
  const ref = step.values[name]?.ref;
  if (ref === undefined) return [];
  const here = Object.entries(step.values).filter(([n, v]) => n !== name && v.ref === ref).map(([n]) => n);
  const there = above.flatMap((c) =>
    Object.entries(c.values ?? {})
      .filter(([n, v]) => v.ref === ref && !(n in step.values))
      .map(([n]) => (c.fn ? `${n} in ${c.fn}` : n)),
  );
  return [...new Set([...here, ...there])];
}

const printedAt = ({ steps, output }: Run, i: number) => 
  // The last step also has what a failing line printed after it.
  JSON.stringify(output.slice(steps[i - 1]?.printed ?? 0, i === steps.length - 1 ? undefined : steps[i]!.printed));

// The numbers in `ref` are left out, because one more object early on shifts them all.
function sameValues(a: Step, b: Step): boolean {
  const names = Object.keys(a.values);
  return names.length === Object.keys(b.values).length
    && names.every((n) => a.values[n]!.text === b.values[n]?.text && a.values[n]!.kind === b.values[n]?.kind);
}

/** The first step where two runs stop agreeing, or -1 if one never strays. */
export function firstDifference(a: Run, b: Run): number {
  const length = Math.min(a.steps.length, b.steps.length);
  for (let i = 0; i < length; i++) {
    const [x, y] = [a.steps[i]!, b.steps[i]!];
    const same = x.line === y.line && x.event === y.event && x.result?.text === y.result?.text && x.result?.kind === y.result?.kind
      && sameValues(x, y) && printedAt(a, i) === printedAt(b, i);
    if (!same) return i;
  }
  return a.steps.length === b.steps.length ? -1 : length;
}
