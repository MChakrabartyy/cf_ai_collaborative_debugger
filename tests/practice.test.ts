import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import { pythonRecorder } from '../recorder/python';
import { check } from '../shared/checks';
import { PRACTICE, type PracticeBug } from '../shared/practice';
import type { Recording } from '../shared/trace';

let python: (source: string) => Recording;
beforeAll(async () => {
  python = pythonRecorder(await loadPyodide());
}, 60_000);
const run = async (bug: PracticeBug, source: string) =>
  bug.language === 'python' ? python(source) : recordJavaScript(source);

/** Bugs that no built-in check claims to find. They need a person or the assistant. */
const NOT_FOUND = ['coldest-night', 'leap-year'];

describe.each(PRACTICE)('$slug', (bug) => {
  it('is broken as written, and the fix works', async () => {
    const broken = await run(bug, bug.source);
    expect(broken.output).not.toEqual(bug.expected);
    if (broken.ending.kind === 'finished') expect(broken.output.join(' / ')).toBe(bug.printed);
    const fixed = await run(bug, bug.fixed);
    expect(fixed.ending).toEqual({ kind: 'finished' });
    expect(fixed.output).toEqual(bug.expected);
  });

  it('has its answer step in the recording', async () => {
    const { steps } = await run(bug, bug.source);
    const { line, at } = bug.answer;
    expect(steps.some((s) => s.line === line && (!at || s.values[at.name]?.text === at.text))).toBe(true);
  });

  it('gets the right step from the checks, and no false alarm once fixed', async () => {
    const recording = await run(bug, bug.source);
    const { line, at } = bug.answer;
    const answer = recording.steps.findIndex((s) => s.line === line && (!at || s.values[at.name]?.text === at.text));
    const found = check(recording);
    if (NOT_FOUND.includes(bug.slug)) expect(found).toEqual([]);
    else expect(found.map((f) => f.step)).toContain(answer);
    expect(check(await run(bug, bug.fixed))).toEqual([]);
  });
});
