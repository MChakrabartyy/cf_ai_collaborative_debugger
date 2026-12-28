import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Replay } from '../../shared/api';
import { historyOf } from '../../shared/explain';
import demo from '../demo.json';
import { Code, Ide } from '../ide';
import { useSteps } from '../player';
import { Link, useTitle } from '../router';
import { OpenRoom, REPO } from '../ui';

const { run, notes } = demo as unknown as Replay;
const PEOPLE = [{ name: 'Noor', line: 4, color: '#2b8f78' }, { name: 'Theo', line: 11, color: '#8d63d6' }];
const LINES = run.source.split('\n');
const LIFE = historyOf(run.steps, 5, 'sum');
const LIT = [[1, '0'], [3, '12'], [8, '"1228"'], [16, '"122835"']] as const;
const TOOLS = [['read_steps', 'Reads'], ['find_change', 'Reads'], ['read_room', 'Reads'], ['add_note', 'Writes'], ['propose_change', 'Asks first'], ['open_room', 'Writes']] as const;
/** The grid squares that are lit in the hero: column, row, strength. */
const SQUARES = [[5, 4, 0.05], [3, 6, 0.05], [6, 9, 0.05], [2, 11, 0.05], [8, 11, 0.06], [19, 2, 0.08], [28, 4, 0.14], [30, 6, 0.14], [26, 8, 0.14], [21, 11, 0.14], [16, 13, 0.1]] as const;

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
  const steps = useSteps(run)!;
  const [at, setAt] = useState(steps.findings[0]!.step);
  const [menu, setMenu] = useState(false);
  const links = (
    <>
      <a href="#features" onClick={() => setMenu(false)}>Features</a>
      <Link href="/practice">Practice bugs</Link>
      <Link href="/docs">API and MCP</Link>
      <a href="#questions" onClick={() => setMenu(false)}>Questions</a>
    </>
  );
  return (
    <div className="home">
      <main id="main">
        <div className="hero">
          <svg className="hero-grid" aria-hidden="true">
            <defs><pattern id="g" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0V36" fill="none" stroke="#fff" strokeOpacity=".055" /></pattern></defs>
            <rect width="100%" height="100%" fill="url(#g)" />
            {SQUARES.map(([x, y, o]) => <rect key={`${x} ${y}`} x={x * 36} y={y * 36} width="36" height="36" fill="#fff" fillOpacity={o} />)}
          </svg>
          <header className="top">
            <a className="skip" href="#features">Skip to content</a>
            <Link href="/" className="name">CollabCode</Link>
            <nav aria-label="Main">{links}</nav>
            <Link href="/new" className="button small">Open a room</Link>
            <button type="button" className="burger" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu(!menu)}><i /><i /><i /></button>
            {menu && <nav className="sheet" aria-label="Menu">{links}<Link href="/new" className="button">Open a room</Link></nav>}
          </header>
          <div className="hero-text">
            <h1>Find the step where your code went wrong</h1>
            <p>Run a program once. CollabCode records every step, so everyone in the room can walk through the same run and see what each variable held.</p>
            <OpenRoom room={{ practice: 'cart-total' }}>Try it on a real bug</OpenRoom>
          </div>
        </div>
        <div className="frame"><Ide steps={steps} at={at} onStep={setAt} file="cart-total.js" title="The cart total is 122835" people={PEOPLE} notes={notes} /></div>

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
          <blockquote>“{steps.findings[0]!.text}”</blockquote>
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
      <footer className="foot">
        <div><strong>CollabCode</strong><p>Step through a bug together.</p><small>Made by Brishti</small></div>
        <nav aria-label="Product"><h3>Product</h3><Link href="/new">Open a room</Link><Link href="/practice">Practice bugs</Link><Link href="/rooms">My rooms</Link></nav>
        <nav aria-label="Build"><h3>Build</h3><Link href="/docs">API and MCP</Link><a href={REPO}>Source code</a><Link href="/status">Status</Link></nav>
        <nav aria-label="Fine print"><h3>Fine print</h3><Link href="/limits">What it does not do</Link><Link href="/privacy">Privacy</Link><Link href="/account">Account</Link></nav>
      </footer>
    </div>
  );
}
