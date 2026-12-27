import type { RecordedValue, Run, Step } from './trace';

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

/** The first step where two runs stop agreeing, or -1 if one never strays. */
export function firstDifference(a: Run, b: Run): number {
  const length = Math.min(a.steps.length, b.steps.length);
  for (let i = 0; i < length; i++) {
    const [x, y] = [a.steps[i]!, b.steps[i]!];
    if (x.line !== y.line || JSON.stringify(x.values) !== JSON.stringify(y.values)) return i;
  }
  return a.steps.length === b.steps.length ? -1 : length;
}
