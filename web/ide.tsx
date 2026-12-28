import type { ReactNode } from 'react';
import type { Note } from '../shared/api';
import { callers, changedAt, describeStep, historyOf } from '../shared/explain';
import type { Steps } from './player';

const TOKENS = /(\/\/.*)|("[^"]*")|\b(function|let|const|for|of|return)\b|\b(\d+)\b|\b([a-z]\w*)(?=\()/gi;
/** Colours one line of the sample program. */
export function Code({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(TOKENS)) {
    parts.push(text.slice(from, m.index));
    const kind = ['', 'com', 'str', 'key', 'num', 'fun'][m.findIndex((g, i) => i > 0 && g !== undefined)];
    parts.push(<span key={m.index} className={`t-${kind}`}>{m[0]}</span>);
    from = m.index + m[0].length;
  }
  return <>{parts}{text.slice(from)}</>;
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICONS = {
  debug: 'M7 5l11 7-11 7z',
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5',
  notes: 'M4 5h16v11H11l-4 4v-4H4z',
  runs: 'M12 7v5l3.5 2M4 12a8 8 0 108-8 8 8 0 00-6.5 3.5M5 3.5V8h4.5',
};

export interface Person { name: string; line: number; color: string }

/** The debugging room as a code editor, playing one recorded run. */
export function Ide({ steps, at, onStep, file, title, people, notes }: { steps: Steps; at: number; onStep: (i: number) => void; file: string; title: string; people: Person[]; notes: Note[] }) {
  const { run, previous, findings } = steps;
  const step = run.steps[at]!;
  const last = run.steps.length - 1;
  const changed = new Map(changedAt(run.steps, previous, at).map((c) => [c.name, c]));
  const found = findings.filter((f) => f.step === at);
  const stack = callers(run, at);
  const life = historyOf(run.steps, at, 'sum');
  const said = run.output.slice(run.steps[at - 1]?.printed ?? 0, at === last ? undefined : step.printed);
  const inline = [...changed.values()].map((c) => `${c.name} = ${c.now.text}`).join('  ');
  return (
    <div className="ide">
      <div className="ide-title">
        <i /><i /><i />
        <span>{title}</span>
        <span className="ide-faces">{people.map((p) => <b key={p.name} style={{ background: p.color }} title={p.name}>{p.name[0]}</b>)}</span>
      </div>
      <div className="ide-body">
        <div className="ide-rail" aria-hidden="true">
          <span className="on"><Icon d={ICONS.debug} /></span>
          <span><Icon d={ICONS.people} /></span>
          <span><Icon d={ICONS.notes} /></span>
          <span><Icon d={ICONS.runs} /></span>
        </div>
        <div className="ide-side">
          <h3>Variables</h3>
          <dl>
            {Object.entries(step.values).map(([name, v]) => (
              <div key={name} className={changed.has(name) ? (found.length ? 'bad' : 'new') : ''}><dt>{name}</dt><dd>{v.text}</dd></div>
            ))}
          </dl>
          <h3>Every value of sum</h3>
          <ol className="ide-life">
            {life.length ? life.map((m) => (
              <li key={m.step}><button type="button" aria-current={m.step === at ? 'step' : undefined} onClick={() => onStep(m.step)}><span>step {m.step + 1}</span>{m.value.text}</button></li>
            )) : <li className="ide-none">Not in this call</li>}
          </ol>
          <h3>Call stack</h3>
          <ul className="ide-stack">
            <li className="on">{step.fn ?? 'main program'}<span>{step.line}</span></li>
            {stack.map((c) => <li key={c.frame}>{c.fn ?? 'main program'}<span>{c.line}</span></li>)}
          </ul>
        </div>
        <div className="ide-main">
          <div className="ide-tabs"><span><em>JS</em>{file}</span></div>
          <div className="ide-bar" role="group" aria-label="Step through the run">
            <button type="button" aria-label="First step" disabled={!at} onClick={() => onStep(0)}><Icon d="M6 5v14M18 5l-9 7 9 7z" /></button>
            <button type="button" aria-label="Step back" disabled={!at} onClick={() => onStep(at - 1)}><Icon d="M15 5l-7 7 7 7" /></button>
            <span>{at + 1} / {last + 1}</span>
            <button type="button" aria-label="Step forward" disabled={at === last} onClick={() => onStep(at + 1)}><Icon d="M9 5l7 7-7 7" /></button>
            <button type="button" aria-label="Last step" disabled={at === last} onClick={() => onStep(last)}><Icon d="M18 5v14M6 5l9 7-9 7z" /></button>
          </div>
          <ol className="ide-code">
            {run.source.trimEnd().split('\n').map((line, i) => {
              const now = i + 1 === step.line;
              const who = people.find((p) => p.line === i + 1);
              return (
                <li key={i} className={now ? (found.length ? 'now bad' : 'now') : ''}>
                  <code><Code text={line} />{who && <u style={{ borderColor: who.color }}><b style={{ background: who.color }}>{who.name}</b></u>}</code>
                  {now && inline && <q>{inline}</q>}
                </li>
              );
            })}
          </ol>
          <div className="ide-panel">
            <div className="ide-panel-tabs" aria-hidden="true"><span className="on">Steps</span><span>Output</span><span>Notes <b>{notes.length}</b></span></div>
            <p className={found.length ? 'bad' : ''}>{found[0]?.text ?? (said.length ? `Printed ${said.join(', ')}` : describeStep(run.steps, previous, at))}</p>
            <div className="ide-steps">
              {run.steps.map((s, i) => {
                const c = changedAt(run.steps, previous, i).at(-1);
                const bad = findings.some((f) => f.step === i);
                return (
                  <button key={i} type="button" className={bad ? 'bad' : ''} aria-current={i === at ? 'step' : undefined} aria-label={`Step ${i + 1}, line ${s.line}`} onClick={() => onStep(i)}>
                    <b>{i + 1}</b><span>{s.event === 'return' ? 'return' : (c?.name ?? 'prints')}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="ide-notes">
          <h3>Notes on this run</h3>
          {notes.map((n) => (
            <button key={n.id} type="button" aria-current={n.step === at ? 'step' : undefined} onClick={() => onStep(n.step ?? 0)}>
              <strong>{n.author}</strong> <span>step {(n.step ?? 0) + 1}</span><p>{n.text}</p>
            </button>
          ))}
          <div className="ide-change">
            <strong>Theo</strong> <span>suggests</span>
            <pre><del>sum + item.price</del>{'\n'}<ins>sum + Number(item.price)</ins></pre>
            <div aria-hidden="true"><span className="yes">Accept</span><span>Decline</span></div>
          </div>
        </div>
      </div>
      <div className="ide-status">
        <span className="live">Live, {people.length} people</span><span className="wide-only">Run 1, finished</span>
        <span className="end">Ln {step.line}</span><span>JavaScript</span><span className="wide-only">Saved</span>
      </div>
    </div>
  );
}
