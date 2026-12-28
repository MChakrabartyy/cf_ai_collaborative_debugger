import { useEffect, useRef, useState, type ReactNode } from 'react';
import { endingText, type Replay } from '../../shared/api';
import { historyOf } from '../../shared/explain';
import demo from '../demo.json';
import { check } from '../../shared/checks';
import type { Run } from '../../shared/trace';
import { Code } from '../code';
import { Ide } from '../ide';
import { inlineValues, Listing, NoteList, useSteps } from '../player';
import { Link, useHash, useTitle } from '../router';
import { SAMPLE } from '../sample';
import { Footer, Hero, OpenRoom, REPO } from '../ui';

const { run, notes, fixed } = demo as unknown as Replay & { fixed: Run };
const FINDING = check(run)[0]!;
const BROKEN_AT = FINDING.step;
const PEOPLE = [{ name: 'Noor', line: 4, color: '#1d8558' }, { name: 'Theo', line: 11, color: '#9350cf' }];
const LINES = run.source.split('\n');
const LIFE = historyOf(run.steps, 5, 'sum');
const LIT = [[1, '0'], [3, '12'], [8, '"1228"'], [16, '"122835"']] as const;
const TOOLS = [['read_steps', 'Reads'], ['find_change', 'Reads'], ['read_room', 'Reads'], ['add_note', 'Writes'], ['propose_change', 'Asks first'], ['open_room', 'Writes']] as const;
/** Fades in once, when it is reached. */
function Reveal({ children, className = '', as: Tag = 'section', id }: { children: ReactNode; className?: string; as?: 'section' | 'div'; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => e!.isIntersecting && (setSeen(true), watch.disconnect()), { rootMargin: '0px 0px -8% 0px' });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return <Tag ref={ref as never} id={id} className={`reveal ${seen ? 'seen' : ''} ${className}`}>{children}</Tag>;
}

const Card = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <article className="card"><h3>{title}</h3><p>{text}</p><div className="card-art" aria-hidden="true">{children}</div></article>
);
const Mini = ({ from, to, now, flag }: { from: number; to: number; now: number; flag?: ReactNode }) => (
  <ol className="mini" start={from}>
    {LINES.slice(from - 1, to).map((l, i) => <li key={i} className={from + i === now ? 'now' : ''}><i>{from + i}</i><code><Code text={l} /></code>{from + i === now && flag}</li>)}
  </ol>
);

const FACTS: { big?: 'mint' | 'grey'; value: string; text: string; how: string }[] = [
  { big: 'mint', value: '85 ms', text: 'for a keystroke to reach the other person in the room.', how: 'Median of 100, on the live site, from the eastern US' },
  { value: '0 of 1,200', text: 'edits lost while people kept losing their connection.', how: '113 dropped connections, local test' },
  { value: '8 of 8', text: 'MCP tools work when a real client calls them.', how: 'Checked on the live site' },
  { value: '11 of 13', text: 'practice bugs where a check points at the right step.', how: 'We wrote both the bugs and the checks' },
  { value: '14 of 14', text: 'programs print the same with the recorder on as with it off.', how: 'JavaScript practice programs and their fixes' },
  { value: '40 people', text: 'can be in one room, 25 of them only watching.', how: 'A limit we set, so the site stays free' },
  { big: 'grey', value: '5 seconds', text: 'is the longest a run can take. It is made for one small program at a time, not a whole project.', how: 'One of the limits we list in full' },
];
const FAQ: [string, ReactNode][] = [
  ['Is it free?', 'Yes. There is no paid plan and no card to enter. The only thing that can cost you money is asking Claude inside a room, because that uses your own Anthropic key.'],
  ['Do I need an account?', 'No. Open a room, send the link, and whoever has it can join. A watch link lets people look without editing.'],
  ['Where does my code run?', 'In the browser of the person who presses Run, inside a sandbox with no network. The code and its recording are then stored with the room so the others can see them.'],
  ['Which languages work?', 'JavaScript, TypeScript and Python, one file at a time. There are no packages and no internet access.'],
  ['Can an AI assistant change my code?', 'Not by itself. Over MCP it can read a recorded run, pin a note and suggest a change. A person in the room has to accept the change.'],
  ['How long is a room kept?', 'Until you delete it, or until nobody has opened it for 90 days.'],
];

export function Home() {
  useTitle('');
  const hash = useHash();
  useEffect(() => { if (hash) document.getElementById(hash)?.scrollIntoView(); }, [hash]);
  return (
    <div className="site home">
      <Hero>
        <h1>Find the step where your code went wrong</h1>
        <p>Run a program once. CollabCode records every step, so everyone in the room can walk through the same run and see what each variable held.</p>
        <OpenRoom room={{ practice: 'cart-total' }}>Try it on a real bug</OpenRoom>
      </Hero>
      <main id="content">
        <div className="frame"><Demo /></div>

        <Reveal className="works">
          <p>Works with</p>
          <ul><li>JavaScript</li><li>TypeScript</li><li>Python</li><li>MCP</li><li>REST API</li></ul>
        </Reveal>

        <Reveal className="part" id="features">
          <h2>A debugger you can share with a link</h2>
          <p className="sub">Everyone opens the same recording, steps through it at their own pace, and points at the line that matters.</p>
          <div className="cards">
            <Card title="Every step is kept" text="Go back as easily as forward. Nothing has to be run again.">
              <div className="art-code"><Mini from={1} to={7} now={4} /><span className="chip">Step 6 of 10</span></div>
            </Card>
            <Card title="Two people, one file" text="Type together, or follow someone through the run.">
              <div className="art-pair">
                <div><Mini from={9} to={14} now={11} flag={<b style={{ background: PEOPLE[1]!.color }}>Theo</b>} /></div>
                <div><Mini from={1} to={6} now={4} flag={<b style={{ background: PEOPLE[0]!.color }}>Noor</b>} /></div>
              </div>
            </Card>
            <Card title="The wrong step lights up" text="Eleven built-in checks look for turns like a number becoming text.">
              <div className="art-grid">
                {Array.from({ length: 18 }, (_, i) => {
                  const lit = LIT.find(([n]) => n === i);
                  return <span key={i} className={lit ? (i === 8 ? 'lit hot' : 'lit') : ''}>{lit?.[1]}</span>;
                })}
              </div>
            </Card>
            <Card title="An MCP server for your assistant" text="Claude reads what really happened, not a guess from the code.">
              <ul className="art-tools"><li>Tools</li>{TOOLS.map(([n, k]) => <li key={n}><code>{n}</code><span>{k}</span></li>)}</ul>
            </Card>
            <Card title="Notes that stay on the step" text="Say it once. It is there when the next person opens the room.">
              <div className="art-notes">
                <div><strong>Built-in check</strong><span>Step 6, sum became text</span></div>
                <div><strong>Theo</strong><span>Step 6, look at line 11</span></div>
                <div><strong>Theo suggests a change</strong><span>Waiting for someone to accept it</span></div>
              </div>
            </Card>
            <Card title="Ask when a value changed" text="One question gives you a variable's whole life.">
              <div className="art-log">
                <pre>{`> find_change  name: sum\n\n`}{LIFE.map((m, i) => `step ${m.step + 1}, line ${run.steps[m.step]!.line}\n  ${i ? `${LIFE[i - 1]!.value.text} became ` : ''}${m.value.text} (${m.value.kind})\n`).join('')}</pre>
                <span className="chip">It was step 6</span>
              </div>
            </Card>
          </div>
        </Reveal>

        <Reveal className="quote">
          <blockquote>“{FINDING.text}”</blockquote>
          <p><strong>Built-in check</strong><span>On step 6 of the run above. No AI involved.</span></p>
        </Reveal>

        <Reveal className="part">
          <h2>Measured, with the tests to repeat it</h2>
          <p className="sub">These are our own test results. The method and the weak spots are <a href={`${REPO}/blob/main/docs/results.md`}>written down</a>.</p>
          <div className="facts">
            {FACTS.map((f) => <div key={f.value} className={`fact ${f.big ?? ''}`}><p><b>{f.value}</b> {f.text}</p><small>{f.how}</small></div>)}
          </div>
        </Reveal>

        <Reveal className="part" id="questions">
          <h2>Questions people ask first</h2>
          <div className="faq">{FAQ.map(([q, a]) => <details key={q} name="faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
        </Reveal>

        <Reveal className="last">
          <h2>Bring the bug you’re stuck on</h2>
          <p>Paste one file, press Run and send the link.</p>
          <Link href="/new" className="button">Open a room</Link>
        </Reveal>
      </main>
      <Footer />
    </div>
  );
}

/** The editor from a real room, playing a recorded run. Accepting the change opens the recording made after the fix. */
function Demo() {
  const [state, setState] = useState<'open' | 'accepted' | 'declined'>('open');
  const shown = state === 'accepted' ? fixed : run;
  const steps = useSteps(shown)!;
  const [at, setAt] = useState(BROKEN_AT);
  const decide = (next: typeof state) => { setState(next); setAt(BROKEN_AT); };
  return (
    <Ide
      title={(
        <>
          <span className="dots" aria-hidden="true"><i /><i /><i /></span>
          <p className="ide-name">The cart total is 122835</p>
          <ul className="people" aria-label="People in this example">{PEOPLE.map((p) => <li key={p.name}><span className="who" style={{ background: p.color }} title={p.name}>{p.name[0]}<span className="sr">{p.name}</span></span></li>)}</ul>
        </>
      )}
      tabs={<span><em>JS</em>cart-total.js</span>}
      code={<Listing source={shown.source} language="javascript" line={shown.steps[at]!.line} wrong={steps.findings.some((f) => f.step === at)} inline={inlineValues(steps, at)} people={PEOPLE} />}
      steps={steps}
      at={at}
      onStep={setAt}
      marks={shown === run ? notes : []}
      waiting={state === 'open' ? notes.length + 1 : 0}
      notes={(
        <>
          {state === 'open' && (
            <div className="change">
              <p><strong>Theo</strong> <span>suggests</span> The price should be a number.</p>
              <pre><del>{SAMPLE.find}</del>{'\n'}<ins>{SAMPLE.replace}</ins></pre>
              <div className="actions"><button type="button" className="button small" onClick={() => decide('accepted')}>Accept</button><button type="button" className="button plain small" onClick={() => decide('declined')}>Decline</button></div>
            </div>
          )}
          {state !== 'open' && <div className="change"><p>{state === 'accepted' ? 'Changed, and recorded again. The total is right now.' : 'You declined the change, so the code stays as it was.'}</p><button type="button" className="quiet" onClick={() => decide('open')}>Go back</button></div>}
          <h3>Notes on run {shown.number}</h3>
          {shown === run ? <NoteList notes={notes} onStep={setAt} /> : <p className="ide-none">Nobody has left a note on this run.</p>}
        </>
      )}
      head={<><span className="ending">{endingText(shown.ending)}</span><span>Run {shown.number}</span></>}
      status={() => <><span className="live">Example room</span><span className="end">Ln {shown.steps[at]!.line}</span><span>JavaScript</span></>}
    />
  );
}
