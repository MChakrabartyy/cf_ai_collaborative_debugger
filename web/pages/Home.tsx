import { useState } from 'react';
import type { Replay } from '../../shared/api';
import { PRACTICE } from '../../shared/practice';
import demo from '../demo.json';
import { Listing, Stepper, Tape, useSteps, Values } from '../player';
import { Link, useTitle } from '../router';
import { Footer, Header, OpenRoom } from '../ui';

const { run, notes } = demo as unknown as Replay;

export function Home() {
  useTitle('');
  const steps = useSteps(run)!;
  const breaks = steps.findings[0]!.step;
  const [at, setAt] = useState(breaks);
  const note = notes.find((n) => n.step === at);
  const wrong = steps.findings.some((f) => f.step === at);
  return (
    <div className="home">
      <div className="yellow">
        <Header />
        <main id="main">
          <section className="hero">
            <h1>12 + 28 + 35 came out as 122835.</h1>
            <div>
              <p>
                Below is the real run. CollabCode kept all {run.steps.length} steps of it. Move through them and watch <code>sum</code> go
                wrong, then do the same with your own code and someone you trust.
              </p>
              <div className="actions">
                <Link href="/new" className="button">Open a room</Link>
                <OpenRoom room={{ practice: 'cart-total' }} className="button plain">Fix this one together</OpenRoom>
              </div>
              <small>Free, and no account needed.</small>
            </div>
          </section>
          <section className="demo" aria-label="A recorded run you can step through">
            <div className="demo-top">
              <Listing source={run.source} line={run.steps[at]!.line} wrong={wrong} />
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
        </main>
      </div>

      <section className="band split">
        <h2>A debugger you can send as a link</h2>
        <div className="prose">
          <p>
            Reading someone else's bug over a call means asking "what's in <code>sum</code> now?" again and again. Here the program runs once, in
            the browser of whoever pressed Run. After that nobody has to run it again. Everyone looks at the same recording.
          </p>
          <p>
            Pin a note to step 6 and it opens at step 6 for the next person. Suggest a change, and the code stays as it is until somebody
            accepts it. Run it again and jump to the first step that came out differently.
          </p>
        </div>
      </section>

      <section className="band does">
        <div>
          <h2>What it does</h2>
          <ul>
            <li>Records JavaScript, TypeScript and Python line by line, up to 5,000 steps or 5 seconds</li>
            <li>Merges typing from everyone in the room, also after a lost connection</li>
            <li>Points at eleven common mistakes without any AI, such as a number turning into text</li>
            <li>Shows every value a variable had, which call it was in, and when two names share one list</li>
            <li>Shares a finished run as a page anyone can step through</li>
            <li>Lets Claude and other assistants read the steps through MCP</li>
          </ul>
        </div>
        <div>
          <h2>What it does not do</h2>
          <ul>
            <li>Install packages, open files or reach the internet from your code</li>
            <li>Debug a whole project. A room holds one file</li>
            <li>Run HTML pages, React or anything else that needs a screen</li>
            <li>Let an assistant run or change your code by itself</li>
            <li>Keep rooms forever. An unused room is deleted after 90 days</li>
          </ul>
          <Link href="/limits">All the limits</Link>
        </div>
      </section>

      <section className="band split">
        <div>
          <h2>Bugs to practice on</h2>
          <p>{PRACTICE.length} small broken programs. Each says what it should print and tells you when you have fixed it.</p>
          <Link href="/practice">See all of them</Link>
        </div>
        <ul className="bug-links">
          {['free-shipping', 'shared-basket', 'missing-user', 'even-numbers'].map((slug) => {
            const bug = PRACTICE.find((b) => b.slug === slug)!;
            return (
              <li key={slug}>
                <OpenRoom room={{ practice: slug }} className="bug-link">
                  <strong>{bug.title}</strong>
                  <span>{bug.symptom}</span>
                </OpenRoom>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="band split">
        <div>
          <h2>Bring your own Claude</h2>
          <p>
            Add CollabCode to Claude Code and give it a room link. It reads the recorded values instead of guessing, and its suggestions wait
            for you. You can also ask Claude inside a room, with your own API key.
          </p>
          <Link href="/docs">API and MCP guide</Link>
        </div>
        <pre tabIndex={0}>{`claude mcp add --transport http collabcode ${location.origin}/mcp

> Read this room and tell me where total goes wrong:
> ${location.origin}/r/…#k=…`}</pre>
      </section>
      <Footer />
    </div>
  );
}
