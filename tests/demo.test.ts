import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { demo } from '../scripts/make-demo';
import { check } from '../shared/checks';
import { changedAt, describeStep, firstDifference, previousSteps } from '../shared/explain';
import { recordJavaScript } from '../recorder/javascript';
import { practiceBySlug } from '../shared/practice';

it('shows a real recording on the home page', async () => {
  expect(JSON.parse(readFileSync('web/demo.json', 'utf8'))).toEqual(await demo());
});

it('describes steps in words', async () => {
  const { run } = await demo();
  const previous = previousSteps(run.steps);
  const words = run.steps.map((_, i) => describeStep(run.steps, previous, i));
  expect(words.slice(1, 6)).toEqual([
    'sum is 0',
    'item is { name: "Tea", price: 12 }',
    'sum became 12',
    'item became { name: "Mug", price: "28" }',
    'sum became "1228"',
  ]);
  expect(words.at(-2)).toBe('total returned "122835"');
  expect(words.at(-1)).toBe('Printed a line');
  expect(changedAt(run.steps, previous, 5).map((c) => c.name)).toEqual(['sum']);
  expect(check(run)[0]?.step).toBe(5);
});

it('finds where a fixed run stops matching', async () => {
  const { run } = await demo();
  const fixed = { ...run, ...(await recordJavaScript(practiceBySlug('cart-total')!.fixed)) };
  expect(firstDifference(run, fixed)).toBe(5);
  expect(firstDifference(run, run)).toBe(-1);
});
