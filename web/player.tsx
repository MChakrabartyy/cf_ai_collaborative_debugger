import { useEffect, useMemo, useRef, useState } from 'react';
import type { Note } from '../shared/api';
import { check, type Finding } from '../shared/checks';
import { callers, changedAt, describeStep, historyOf, previousSteps, sharedNames } from '../shared/explain';
import type { Language, Recording } from '../shared/trace';
import { Code } from './code';

/** Everything the step views need, worked out once per run. */
export interface Steps {
  run: Recording;
  previous: number[];
  findings: Finding[];
}
export function useSteps(run: Recording | null): Steps | null {
  return useMemo(() => run && { run, previous: previousSteps(run.steps), findings: check(run) }, [run]);
}

/** Steps share the width when there are few, and scroll when there are many. */
const SMALLEST = 74;
const LARGEST = 116;

/** The recorded run as a strip of steps. Only the cells on screen exist. */
export function Tape({ steps, at, onStep, notes = [] }: { steps: Steps; at: number; onStep: (i: number) => void; notes?: Note[] }) {
  const { run, previous, findings } = steps;
  const strip = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 1400 });
  const wrong = useMemo(() => new Set(findings.map((f) => f.step)), [findings]);
  const noted = useMemo(() => new Set(notes.map((n) => n.step)), [notes]);
  const total = run.steps.length;
  const CELL = Math.min(LARGEST, Math.max(SMALLEST, Math.floor(view.width / total)));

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
  }, [at, total, CELL]);

  const first = Math.max(0, Math.floor(view.left / CELL) - 3);
  const last = Math.min(total, Math.ceil((view.left + view.width) / CELL) + 3);
  const cells = [];
  for (let i = first; i < last; i++) {
    const step = run.steps[i]!;
    const changed = changedAt(run.steps, previous, i).at(-1);
    const prints = step.printed > (run.steps[i - 1]?.printed ?? 0);
    const kind = wrong.has(i) ? ' wrong' : '';
    cells.push(
      <button
        key={i}
        type="button"
        tabIndex={-1}
        className={`cell${kind}`}
        style={{ left: i * CELL, width: CELL - 4 }}
        aria-current={i === at ? 'step' : undefined}
        title={describeStep(run.steps, previous, i)}
        onClick={() => onStep(i)}
      >
        <span className="cell-top">
          <b>{i + 1}</b>
          {noted.has(i) && <i className="dot" title="Has a note" />}
        </span>
        <span className="cell-name">{step.event === 'test' ? 'test' : step.event === 'return' ? 'return' : (changed?.name ?? (prints ? 'prints' : ''))}</span>
      </button>,
    );
  }
  return (
    <div className="strip" ref={strip} onScroll={(e) => setView({ left: e.currentTarget.scrollLeft, width: e.currentTarget.clientWidth })}>
      <div style={{ width: total * CELL, height: '100%', position: 'relative' }}>{cells}</div>
    </div>
  );
}

const MAX_CALLERS = 8;
const MAX_NAMES = 200;
const MAX_MOMENTS = 40;

/** The variable that changed last in this call, so the side panel has something to show before anyone picks one. */
function lastChanged({ run, previous }: Steps, at: number): string {
  const step = run.steps[at]!;
  for (let i = at, tries = 0; i >= 0 && tries < 50; i = previous[i]!, tries++) {
    const name = changedAt(run.steps, previous, i).at(-1)?.name;
    if (name !== undefined && Object.hasOwn(step.values, name)) return name;
  }
  return '';
}

/** What every name held at this step, the life of one of them, and which calls led here. */
export function Variables({ steps, at, onStep }: { steps: Steps; at: number; onStep: (i: number) => void }) {
  const [picked, setPicked] = useState('');
  const box = useRef<HTMLDListElement>(null);
  const { run, previous, findings } = steps;
  const step = run.steps[at]!;
  const changed = new Map(changedAt(run.steps, previous, at).map((c) => [c.name, c]));
  const bad = findings.some((f) => f.step === at);
  const names = Object.entries(step.values);
  const above = callers(run, at);
  const shared = sharedNames(step, above);
  const watched = Object.hasOwn(step.values, picked) ? picked : lastChanged(steps, at);
  // Keeps what changed in sight, without moving the page around the editor.
  useEffect(() => {
    const row = box.current?.querySelector('.new, .bad')?.getBoundingClientRect();
    const pane = box.current?.closest('.ide-side, .ide-panel-body');
    const view = pane?.getBoundingClientRect();
    if (row && pane && view && (row.top < view.top || row.bottom > view.bottom)) pane.scrollTop += row.top - view.top - 40;
  }, [at, run]);
  return (
    <div className="values">
      <h3>Variables</h3>
      <dl ref={box}>
        {names.length === 0 && <div className="ide-none">None yet</div>}
        {names.slice(0, MAX_NAMES).map(([name, value]) => {
          const was = changed.get(name)?.was;
          const also = shared(name);
          return (
            <div key={name} className={`${changed.has(name) ? (bad ? 'bad' : 'new') : ''}${picked === name ? ' picked' : ''}`}>
              <dt><button type="button" aria-expanded={picked === name} title="Show every value it had" onClick={() => setPicked(picked === name ? '' : name)}>{name}</button></dt>
              <dd title={value.text}>{value.text}</dd>
              {was && <dd className="was">was {was.text}</dd>}
              {also.length > 0 && <dd className="also">Same {value.kind} as {also.join(', ')}</dd>}
            </div>
          );
        })}
        {names.length > MAX_NAMES && <div className="ide-none">And {names.length - MAX_NAMES} more</div>}
      </dl>
      {watched && <><h3>Every value of {watched}</h3><History steps={steps} at={at} name={watched} onStep={onStep} /></>}
      <section aria-label="Call stack">
        <h3>Call stack</h3>
        <p className="here">{step.fn ?? 'main program'}<span>line {step.line}</span></p>
        {above.slice(0, MAX_CALLERS).map((c) => (
          <details key={c.frame}>
            <summary>{c.fn ?? 'main program'}{c.line ? <span>line {c.line}</span> : ''}</summary>
            {c.values && Object.keys(c.values).length > 0 ? (
              <dl>{Object.entries(c.values).slice(0, MAX_NAMES).map(([name, v]) => <div key={name}><dt>{name}</dt><dd title={v.text}>{v.text}</dd></div>)}</dl>
            ) : <p className="ide-none">No step was recorded in it before this call.</p>}
          </details>
        ))}
        {above.length > MAX_CALLERS && <p className="ide-none">And {above.length - MAX_CALLERS} more calls above that</p>}
      </section>
    </div>
  );
}

/** The life of one variable: each value it had in this call, and when. */
function History({ steps: { run }, at, name, onStep }: { steps: Steps; at: number; name: string; onStep: (i: number) => void }) {
  const all = historyOf(run.steps, at, name);
  const now = all.findLastIndex((m) => m.step <= at);
  const from = Math.max(0, Math.min(now - MAX_MOMENTS / 2, all.length - MAX_MOMENTS));
  return (
    <ol className="history" aria-label={`Every value of ${name}`}>
      {from > 0 && <li className="ide-none">{from} earlier</li>}
      {all.slice(from, from + MAX_MOMENTS).map((m, i) => (
        <li key={m.step}>
          <button type="button" aria-current={from + i === now ? 'step' : undefined} title={m.value.text} onClick={() => onStep(m.step)}><span>step {m.step + 1}</span> <b>{m.value.text}</b></button>
        </li>
      ))}
      {from + MAX_MOMENTS < all.length && <li className="ide-none">{all.length - from - MAX_MOMENTS} later</li>}
    </ol>
  );
}

/** What changed at a step, short enough to sit at the end of its line. */
export function inlineValues({ run, previous }: Steps, at: number): string {
  const text = changedAt(run.steps, previous, at).slice(-3).map((c) => `${c.name} = ${c.now.text}`).join('  ');
  return text.length > 70 ? `${text.slice(0, 69)}…` : text;
}

/** Code that cannot be edited, with the current line marked. */
export function Listing({ source, language, line, wrong, inline, people = [] }: { source: string; language: Language; line: number | null; wrong?: boolean; inline?: string; people?: { name: string; line: number; color: string }[] }) {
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
          <code>{text ? <Code text={text} language={language} /> : ' '}</code>
          {people.filter((p) => p.line === i + 1).map((p) => <span key={p.name} className="caret" style={{ background: p.color }}>{p.name}</span>)}
          {i + 1 === line && inline && <span className="inline">{inline}</span>}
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
