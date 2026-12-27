import { writeFileSync } from 'node:fs';
import { recordJavaScript } from '../recorder/javascript';
import type { Replay } from '../shared/api';
import { practiceBySlug } from '../shared/practice';

/** Records the run on the home page with the real recorder. `npx vitest` keeps it honest. */
export async function demo(): Promise<Replay> {
  const bug = practiceBySlug('cart-total')!;
  const run = { id: 'demo', number: 1, ranBy: 'Noor', startedAt: 0, ...(await recordJavaScript(bug.source)) };
  const at = (line: number, text: string) => run.steps.findIndex((s) => s.line === line && s.values.sum?.text === text);
  const note = (id: string, author: string, step: number, text: string) =>
    ({ id, runId: 'demo', step, author, kind: 'person' as const, text, createdAt: 0 });
  return {
    id: 'demo',
    title: bug.title,
    run,
    notes: [
      note('a', 'Noor', 1, 'All three items are in the cart when it gets here.'),
      note('b', 'Theo', at(4, '"1228"'), 'The price of the mug has quotes around it. Look at line 11.'),
    ],
    createdAt: 0,
  };
}

if (process.argv.includes('--write')) writeFileSync('web/demo.json', JSON.stringify(await demo()));
