import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { endingText, type Note } from '../shared/api';
import { describeStep } from '../shared/explain';
import { Tape, Variables, type Steps } from './player';

const ICONS = {
  debug: 'M7 5l11 7-11 7z',
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5',
  notes: 'M4 5h16v11H11l-4 4v-4H4z',
  runs: 'M12 7v5l3.5 2M4 12a8 8 0 108-8 8 8 0 00-6.5 3.5M5 3.5V8h4.5',
  first: 'M6 5v14M18 5l-9 7 9 7z',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  last: 'M18 5v14M6 5l9 7-9 7z',
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

/** Another list for the left side, such as the runs or the people. */
export interface View { id: string; label: string; icon: 'runs' | 'people'; body: ReactNode }

interface Props {
  title: ReactNode;
  tabs: ReactNode;
  code: ReactNode;
  steps: Steps | null;
  at: number;
  onStep: (i: number) => void;
  /** Shown instead of the steps before anything has run. */
  empty?: ReactNode;
  views?: View[];
  notes: ReactNode;
  /** The notes on this run. Their steps get a dot. */
  marks: Note[];
  /** What waits in the notes, shown as a number on the tab. */
  waiting?: number;
  head?: ReactNode;
  verdict?: ReactNode;
  status: (open: (view: string) => void) => ReactNode;
}

/** The debugging room as a code editor. It fits itself to the space it gets: wide, middle or phone. */
export function Ide({ title, tabs, code, steps, at, onStep, empty, views = [], notes, marks, waiting = marks.length, head, verdict, status }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<'wide' | 'middle' | 'phone'>('wide');
  const [side, setSide] = useState('variables');
  const [tab, setTab] = useState('steps');
  const [showNotes, setShowNotes] = useState(true);
  useLayoutEffect(() => {
    const measure = () => setSize(box.current!.clientWidth >= 1080 ? 'wide' : box.current!.clientWidth >= 720 ? 'middle' : 'phone');
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const phone = size === 'phone';
  const total = steps?.run.steps.length ?? 0;
  const variables = steps && total > 0 ? <Variables steps={steps} at={at} onStep={onStep} /> : <p className="ide-none">Variables show up here once the code has run.</p>;
  const sides = [{ id: 'variables', label: 'Variables', icon: 'debug' as const, body: variables }, ...views];
  const output = steps && (at >= total - 1 ? steps.run.output : steps.run.output.slice(0, steps.run.steps[at]!.printed));
  const panels = [
    { id: 'steps', label: 'Steps', body: steps && total > 0 ? <StepsPanel steps={steps} at={at} onStep={onStep} marks={marks} /> : steps ? <NoSteps steps={steps} /> : empty },
    ...(phone ? [sides[0]!] : []),
    { id: 'output', label: 'Output', body: <pre className="output" tabIndex={0}>{output?.length ? `${output.length > 500 ? `(${output.length - 500} earlier lines)\n` : ''}${output.slice(-500).join('\n')}` : 'Nothing printed yet'}</pre> },
    ...(size === 'wide' ? [] : [{ id: 'notes', label: 'Notes', count: waiting, body: <div className="ide-notes">{notes}</div> }]),
    ...(phone ? views : []),
  ];
  const panel = panels.find((p) => p.id === tab) ?? panels[0]!;
  const open = sides.find((s) => s.id === side);
  const column = size === 'wide' && showNotes;
  const columns = `48px ${open ? '244px ' : ''}minmax(0, 1fr)${column ? ' 270px' : ''}`;

  return (
    <div className="ide" data-size={size} ref={box}>
      <header className="ide-title">{title}</header>
      <div className="ide-body" style={phone ? undefined : { gridTemplateColumns: columns }}>
        {!phone && (
          <nav className="ide-rail" aria-label="Side panels">
            {sides.map((s) => <button key={s.id} type="button" title={s.label} aria-label={s.label} aria-pressed={side === s.id} onClick={() => setSide(side === s.id ? '' : s.id)}><Icon name={s.icon} /></button>)}
            {size === 'wide' && <button type="button" title="Notes" aria-label="Notes" aria-pressed={showNotes} onClick={() => setShowNotes(!showNotes)}><Icon name="notes" />{waiting > 0 && <b>{waiting}</b>}</button>}
          </nav>
        )}
        {!phone && open && <section className="ide-side" aria-label={open.label}>{open.body}</section>}
        <div className="ide-main">
          <div className="ide-tabs">{tabs}</div>
          <section className="ide-code" aria-label="Program">{code}</section>
          <section className="ide-panel" aria-label="Recorded run">
            <div className="ide-panel-tabs">
              {panels.map((p) => <button key={p.id} type="button" aria-pressed={p === panel} onClick={() => setTab(p.id)}>{p.label}{'count' in p && (p.count as number) > 0 && <b>{p.count as number}</b>}</button>)}
              {head && <div className="tape-head">{head}</div>}
            </div>
            <div className="ide-panel-body">{verdict}{panel.body}</div>
          </section>
          {total > 0 && (
            <div className="ide-bar" role="group" aria-label="Step through the run">
              <button type="button" aria-label="First step" disabled={at <= 0} onClick={() => onStep(0)}><Icon name="first" /></button>
              <button type="button" aria-label="Previous step" disabled={at <= 0} onClick={() => onStep(at - 1)}><Icon name="back" /></button>
              <span aria-hidden="true">{at + 1} / {total}</span>
              <button type="button" aria-label="Next step" disabled={at >= total - 1} onClick={() => onStep(at + 1)}><Icon name="next" /></button>
              <button type="button" aria-label="Last step" disabled={at >= total - 1} onClick={() => onStep(total - 1)}><Icon name="last" /></button>
            </div>
          )}
        </div>
        {column && <aside className="ide-notes" aria-label="Notes and changes">{notes}</aside>}
      </div>
      <footer className="ide-status">{status((view) => (phone ? setTab(view) : setSide(view)))}</footer>
    </div>
  );
}

function StepsPanel({ steps, at, onStep, marks }: { steps: Steps; at: number; onStep: (i: number) => void; marks: Note[] }) {
  const { run, previous, findings } = steps;
  const step = run.steps[at]!;
  const total = run.steps.length;
  const found = findings.filter((f) => f.step === at);
  const said = run.output.slice(run.steps[at - 1]?.printed ?? 0, at === total - 1 ? undefined : step.printed);
  const words = describeStep(run.steps, previous, at);
  const text = words === 'Printed a line' && said.length ? `Printed ${said.join(', ')}` : words;
  const other = findings.find((f) => f.step !== at);
  return (
    <div className="steps">
      <div className="steps-text">
        <p className="where">
          Step {at + 1} of {total}, line {step.line}{step.fn ? `, inside ${step.fn}` : ''}
          {!found.length && other && <button type="button" className="quiet" onClick={() => onStep(other.step)}>A check flagged step {other.step + 1}</button>}
        </p>
        <p className={found.length ? 'said bad' : 'said'}>{text}</p>
        {found.map((f) => <p key={f.rule + f.text} className="finding">{f.text}</p>)}
        {at === total - 1 && run.ending.kind !== 'finished' && <p className="finding">{endingText(run.ending)}</p>}
      </div>
      <label className="scrub">
        <span className="sr">Step</span>
        <input type="range" min={1} max={total} value={at + 1} onChange={(e) => onStep(Number(e.target.value) - 1)} aria-valuetext={`Step ${at + 1} of ${total}. ${words}`} />
      </label>
      <Tape steps={steps} at={at} onStep={onStep} notes={marks} />
    </div>
  );
}

function NoSteps({ steps: { run } }: { steps: Steps }) {
  return (
    <>
      <p className="where">No steps were recorded</p>
      <p className="said">{run.ending.kind === 'finished' ? 'This program has nothing to step through' : endingText(run.ending)}</p>
      {run.output.length > 0 && <p>It printed {run.output.length === 1 ? 'one line' : `${run.output.length} lines`}. See Output.</p>}
    </>
  );
}
