import { useEffect, useMemo, useRef, useState } from 'react';
import { endingText, type Note } from '../shared/api';
import { check, type Finding } from '../shared/checks';
import { callers, changedAt, describeStep, historyOf, previousSteps, sharedNames } from '../shared/explain';
import type { Recording, RecordedValue } from '../shared/trace';

/** Everything the step views need, worked out once per run. */
export interface Steps {
  run: Recording;
  previous: number[];
  findings: Finding[];
}
export function useSteps(run: Recording | null): Steps | null {
  return useMemo(() => run && { run, previous: previousSteps(run.steps), findings: check(run) }, [run]);
}

const CELL = 128;

/** The recorded run as a strip of steps. Only the cells on screen exist. */
export function Tape({ steps, at, onStep, notes = [] }: { steps: Steps; at: number; onStep: (i: number) => void; notes?: Note[] }) {
  const { run, previous, findings } = steps;
  const strip = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 1400 });
  const wrong = useMemo(() => new Set(findings.map((f) => f.step)), [findings]);
  const noted = useMemo(() => new Set(notes.map((n) => n.step)), [notes]);
  const total = run.steps.length;

  useEffect(() => {
    const el = strip.current!;
    const measure = () => setView({ left: el.scrollLeft, width: el.clientWidth });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    const el = strip.current!;
    const left = at * CELL;
    if (left < el.scrollLeft + 8 || left + CELL > el.scrollLeft + el.clientWidth - 8) {
      el.scrollTo({ left: left - el.clientWidth / 2 + CELL / 2 });
    }
  }, [at, total]);

  const first = Math.max(0, Math.floor(view.left / CELL) - 3);
  const last = Math.min(total, Math.ceil((view.left + view.width) / CELL) + 3);
  const cells = [];
  for (let i = first; i < last; i++) {
    const step = run.steps[i]!;
    const changed = changedAt(run.steps, previous, i).at(-1);
    const said = run.output.slice(run.steps[i - 1]?.printed ?? 0, step.printed).at(-1);
    const label = step.result && step.event !== 'line' ? step.result.text : changed ? newPart(changed.was?.text ?? '', changed.now.text) : (said ?? '');
    const kind = wrong.has(i) ? ' wrong' : '';
    cells.push(
      <button
        key={i}
        type="button"
        tabIndex={-1}
        className={`cell${kind}`}
        style={{ left: i * CELL }}
        aria-current={i === at ? 'step' : undefined}
        title={describeStep(run.steps, previous, i)}
        onClick={() => onStep(i)}
      >
        <span className="cell-top">
          <b>{i + 1}</b> line {step.line}
          {noted.has(i) && <i className="dot" title="Has a note" />}
        </span>
        <span className="cell-name">{step.event === 'test' ? 'test' : step.event === 'return' ? 'return' : (changed?.name ?? (said === undefined ? '' : 'prints'))}</span>
        <span className="cell-value">{label}</span>
      </button>,
    );
  }
  return (
    <div className="strip" ref={strip} onScroll={(e) => setView({ left: e.currentTarget.scrollLeft, width: e.currentTarget.clientWidth })}>
      <div style={{ width: total * CELL, height: '100%', position: 'relative' }}>{cells}</div>
    </div>
  );
}

export function Stepper({ steps, at, onStep }: { steps: Steps; at: number; onStep: (i: number) => void }) {
  const total = steps.run.steps.length;
  return (
    <div className="stepper">
      <button type="button" className="square" aria-label="Previous step" disabled={at <= 0} onClick={() => onStep(at - 1)}>←</button>
      <label>
        <span className="sr">Step</span>
        <input type="range" min={1} max={total} value={at + 1} onChange={(e) => onStep(Number(e.target.value) - 1)}
          aria-valuetext={`Step ${at + 1} of ${total}. ${describeStep(steps.run.steps, steps.previous, at)}`} />
      </label>
      <button type="button" className="square" aria-label="Next step" disabled={at >= total - 1} onClick={() => onStep(at + 1)}>→</button>
      <span className="count" aria-hidden="true">Step {at + 1} of {total}</span>
    </div>
  );
}

/** For a long value that changed a little, the part that is new. The cells are too small for more. */
function newPart(was: string, now: string): string {
  if (now.length <= 14 || !was) return now;
  let same = 0;
  while (same < now.length && was[same] === now[same]) same++;
  const from = Math.max(...[', ', '{ ', '['].map((mark) => {
    const at = now.lastIndexOf(mark, same - 1);
    return at < 0 ? 0 : at + mark.length;
  }));
  return from > 1 && from < now.length ? `…${now.slice(from)}` : now;
}

const kindName = (v: RecordedValue) => (v.kind === 'other' ? '' : v.kind);

const MAX_CALLERS = 8;
const MAX_NAMES = 200;

/** What every name held at this step, and which calls led here. */
export function Values({ steps, at, onStep }: { steps: Steps; at: number; onStep: (i: number) => void }) {
  const [watched, setWatched] = useState('');
  const { run, previous, findings } = steps;
  const step = run.steps[at];
  if (!step) return <EmptyRun run={run} />;
  const changed = new Map(changedAt(run.steps, previous, at).map((c) => [c.name, c]));
  const found = findings.filter((f) => f.step === at);
  const names = Object.entries(step.values).sort(([a], [b]) => Number(changed.has(b)) - Number(changed.has(a)));
  const above = callers(run, at);
  const shared = sharedNames(step, above);
  const isLast = at === run.steps.length - 1;
  // A line that prints and then fails has no step of its own, so the last step shows everything.
  const output = isLast ? run.output : run.output.slice(0, step.printed);
  return (
    <div className="values">
      <p className="where">Line {step.line}{step.fn ? `, inside ${step.fn}` : ''}</p>
      <h2 className={found.length ? 'wrong-text' : ''}>{describeStep(run.steps, previous, at)}</h2>
      {found.map((f) => <p key={f.rule + f.text} className="finding">{f.text}</p>)}
      {isLast && run.ending.kind !== 'finished' && <p className="finding">{endingText(run.ending)}</p>}
      <dl>
        {names.slice(0, MAX_NAMES).map(([name, value]) => {
          const was = changed.get(name)?.was;
          const also = shared(name);
          return (
            <div key={name} className={changed.has(name) ? 'changed' : ''}>
              <dt>
                <button type="button" className="quiet" aria-expanded={watched === name} title="Every value it had" onClick={() => setWatched(watched === name ? '' : name)}>{name}</button>
                {' '}<span className={`kind ${value.kind}`}>{kindName(value)}</span>
              </dt>
              <dd>
                {value.text}
                {was && <span className="was">was {was.text}</span>}
                {also.length > 0 && <span className="also">Same {value.kind} as <code>{also.join(', ')}</code></span>}
                {watched === name && <History steps={steps} at={at} name={name} onStep={onStep} />}
              </dd>
            </div>
          );
        })}
        {names.length > MAX_NAMES && <div><dt>And {names.length - MAX_NAMES} more names</dt></div>}
        <div>
          <dt>Printed so far</dt>
          <dd className="output">{output.length ? output.slice(-50).join('\n') : 'Nothing yet'}</dd>
        </div>
      </dl>
      {above.length > 0 && (
        <section className="callers" aria-label="Call stack">
          {above.slice(0, MAX_CALLERS).map((c) => (
            <details key={c.frame}>
              <summary>Called from {c.fn ?? 'the main program'}{c.line ? `, line ${c.line}` : ''}</summary>
              {c.values && Object.keys(c.values).length > 0 ? (
                <dl>{Object.entries(c.values).slice(0, MAX_NAMES).map(([name, v]) => <div key={name}><dt>{name}</dt><dd>{v.text}</dd></div>)}</dl>
              ) : <p>No step was recorded in it before this call.</p>}
            </details>
          ))}
          {above.length > MAX_CALLERS && <p>And {above.length - MAX_CALLERS} more calls above that</p>}
        </section>
      )}
    </div>
  );
}

const MAX_MOMENTS = 40;

/** The life of one variable: each value it had in this call, and when. */
function History({ steps: { run }, at, name, onStep }: { steps: Steps; at: number; name: string; onStep: (i: number) => void }) {
  const all = historyOf(run.steps, at, name);
  const now = all.findLastIndex((m) => m.step <= at);
  const from = Math.max(0, Math.min(now - MAX_MOMENTS / 2, all.length - MAX_MOMENTS));
  return (
    <ol className="history" aria-label={`Every value of ${name}`}>
      {from > 0 && <li>{from} earlier</li>}
      {all.slice(from, from + MAX_MOMENTS).map((m, i) => (
        <li key={m.step}>
          <button type="button" aria-current={from + i === now ? 'step' : undefined} onClick={() => onStep(m.step)}><span>Step {m.step + 1}</span> {m.value.text}</button>
        </li>
      ))}
      {from + MAX_MOMENTS < all.length && <li>{all.length - from - MAX_MOMENTS} later</li>}
    </ol>
  );
}

function EmptyRun({ run }: { run: Recording }) {
  return (
    <div className="values">
      <p className="where">No steps were recorded</p>
      <h2>{run.ending.kind === 'finished' ? 'This program has nothing to step through' : endingText(run.ending)}</h2>
      {run.output.length > 0 && <dl><div><dt>Printed</dt><dd className="output">{run.output.slice(-50).join('\n')}</dd></div></dl>}
    </div>
  );
}

/** Code that cannot be edited, with the current line marked. */
export function Listing({ source, line, wrong, people = [] }: { source: string; line: number | null; wrong?: boolean; people?: { name: string; line: number; color: string }[] }) {
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = current.current;
    const box = el?.closest('.listing');
    if (el && box && (el.offsetTop < box.scrollTop || el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight)) {
      box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 });
    }
  }, [line]);
  return (
    <ol className="listing" aria-label="Code">
      {source.replace(/\n$/, '').split('\n').map((text, i) => (
        <li key={i} ref={i + 1 === line ? current : null} className={i + 1 === line ? (wrong ? 'now wrong' : 'now') : ''}>
          {text || ' '}
          {people.filter((p) => p.line === i + 1).map((p) => <span key={p.name} className="caret" style={{ background: p.color }}>{p.name}</span>)}
        </li>
      ))}
    </ol>
  );
}

/** Left and right arrows move through the run, unless the person is typing. */
export function useArrowKeys(at: number, total: number, onStep: (i: number) => void): void {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.altKey || e.ctrlKey || e.metaKey || target.closest('input, textarea, select, dialog, [contenteditable="true"]')) return;
      const next = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : -1;
      if (next < 0 || next >= total) return;
      e.preventDefault();
      onStep(next);
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, [at, total, onStep]);
}

export function NoteList({ notes, onStep, onRemove }: { notes: Note[]; onStep: (i: number) => void; onRemove?: (id: string) => void }) {
  return (
    <ul className="notes">
      {notes.map((n) => (
        <li key={n.id}>
          <div className="note-head">
            <strong>{n.author}</strong>
            {n.kind !== 'person' && <span className="tag">{n.kind === 'assistant' ? 'AI' : 'from a tool'}</span>}
            {n.step !== null && <button type="button" className="quiet" onClick={() => onStep(n.step!)}>Step {n.step + 1}</button>}
            {onRemove && <button type="button" className="quiet remove" aria-label={`Delete the note by ${n.author}`} onClick={() => onRemove(n.id)}>Delete</button>}
          </div>
          <p>{n.text}</p>
        </li>
      ))}
    </ul>
  );
}
