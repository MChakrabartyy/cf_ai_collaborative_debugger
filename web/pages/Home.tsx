import { useState } from 'react';
import type { Replay } from '../../shared/api';
import { historyOf } from '../../shared/explain';
import { PRACTICE } from '../../shared/practice';
import demo from '../demo.json';
import { Listing, Stepper, Tape, useSteps, Values } from '../player';
import { Link, useTitle } from '../router';
import { Footer, Header, OpenRoom } from '../ui';
import { RoomForm } from './NewRoom';
import { BugRows } from './Practice';

const { run, notes } = demo as unknown as Replay;
const PEOPLE = [{ name: 'Noor', line: 4, color: '#0b6b42' }, { name: 'Theo', line: 11, color: '#1f4fd8' }];
const LIFE = historyOf(run.steps, 5, 'sum');
/** The same words the MCP tool find_change uses. */
const told = (v: { text: string; kind: string }) => `${v.text} (${v.kind})`;

export function Home() {
  useTitle('');
  const steps = useSteps(run)!;
  const breaks = steps.findings[0]!.step;
  const [at, setAt] = useState(breaks);
  const note = notes.find((n) => n.step === at);
  const wrong = steps.findings.some((f) => f.step === at);
  const show = (step: number) => {
    setAt(step);
    document.getElementById('demo')?.scrollIntoView();
  };
  return (
    <div className="home">
      <main id="main">
        <div className="yellow">
          <Header />
          <section className="hero">
            <h1>12 + 28 + 35 came out as 122835.</h1>
            <div>
              <p>This is the recording of that run. Step through it with someone and find where <code>sum</code> goes wrong.</p>
              <div className="actions">
                <OpenRoom room={{ practice: 'cart-total' }}>Fix this one together</OpenRoom>
                <Link href="/new" className="button plain">Use your own code</Link>
              </div>
              <small>Free, and no account needed.</small>
            </div>
          </section>
          <section className="demo" id="demo" aria-label="A recorded run you can step through">
            <div className="demo-top">
              <Listing source={run.source} line={run.steps[at]!.line} wrong={wrong} people={PEOPLE} />
              <div className="demo-side">
                <Values steps={steps} at={at} onStep={setAt} />
                {note && <p className="demo-note"><strong>{note.author}</strong> {note.text}</p>}
              </div>
            </div>
          </section>
          <section className="tape" aria-label="Steps">
            <Stepper steps={steps} at={at} onStep={setAt} />
            <Tape steps={steps} at={at} onStep={setAt} notes={notes} />
          </section>
        </div>

        <section className="band">
          <h2>At step 6, <code>sum</code> stops being a number</h2>
          <ol className="life">
            {LIFE.map(({ step, value }) => (
              <li key={step} className={value.kind === 'text' ? 'text' : ''} style={{ flexGrow: value.text.length + 2 }}>
                <button type="button" onClick={() => show(step)}>
                  <span>Step {step + 1}</span>
                  <b>{value.text}</b>
                  <span>{value.kind}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="aside">Click any variable in a run to see its whole life like this. Eleven built-in checks look for turns like step 6, without any AI.</p>
        </section>

        <section className="band">
          <h2>One person runs it. Everyone sees the same steps.</h2>
          <figure className="shot">
            <picture>
              <source media="(max-width: 760px)" srcSet="/room-phone.webp" width="390" height="844" />
              <img src="/room.webp" width="1360" height="850" loading="lazy" alt="A room with the cart program open. Noor and Theo are both in it. The strip at the bottom is on step 6, a note points at line 11, and a suggested change waits to be accepted." />
            </picture>
            <figcaption>A real room. Noor and Theo are example names.</figcaption>
          </figure>
          <div className="under-shot">
            <p>Type at the same time, pin a note to a step, or follow someone through the run. If your connection drops, your typing is merged when it comes back.</p>
            <p>A suggested change leaves the code alone until somebody accepts it. Run again and jump to the first step that came out differently.</p>
          </div>
        </section>

        <section className="ink">
          <div className="band">
            <h2>Give Claude the recording, not a guess</h2>
            <div className="claude">
              <div>
                <p>Add the MCP server to Claude Code and paste a room link. It reads what each variable held. It cannot run or change your code.</p>
                <Link href="/docs">API and MCP guide</Link>
              </div>
              <pre tabIndex={0}>{`$ claude mcp add --transport http collabcode ${location.origin}/mcp

find_change  name: sum
`}{LIFE.map(({ step, value }, i) => (
                <span key={step} className={value.kind === 'text' ? 'hot' : ''}>{`step ${step + 1}, line ${run.steps[step]!.line}, in total: ${i ? `${told(LIFE[i - 1]!.value)} became ` : ''}${told(value)}\n`}</span>
              ))}</pre>
            </div>
          </div>
        </section>

        <section className="band">
          <h2>{PRACTICE.length} small programs that print the wrong thing</h2>
          <BugRows slugs={['free-shipping', 'missing-user', 'shared-basket', 'even-numbers', 'exact-change']} />
          <Link href="/practice">All practice bugs</Link>
        </section>

        <section className="yellow start">
          <div className="band">
            <div>
              <h2>Now yours</h2>
              <p>One file of JavaScript, TypeScript or Python. No packages, no internet, and a run stops after 5 seconds. <Link href="/limits">All the limits</Link></p>
            </div>
            <RoomForm />
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
