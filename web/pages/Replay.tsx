import { useCallback, useEffect, useState } from 'react';
import { endingText, type Replay } from '../../shared/api';
import { api } from '../api';
import { Listing, NoteList, Stepper, Tape, useArrowKeys, useSteps, Values } from '../player';
import { go, Link, useHash, useTitle } from '../router';
import { ago, Header, OpenRoom } from '../ui';

const stepIn = (hash: string) => Math.max(0, Number(hash.match(/step=(\d+)/)?.[1] ?? 1) - 1);

export function ReplayPage({ id }: { id: string }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const [error, setError] = useState('');
  const [at, setAt] = useState(() => stepIn(location.hash));
  const hash = useHash();
  useTitle(replay?.title ?? 'Replay');
  const steps = useSteps(replay?.run ?? null);
  const total = replay?.run.steps.length ?? 0;
  const onStep = useCallback((i: number) => {
    setAt(i);
    go(`${location.pathname}#step=${i + 1}`, true);
  }, []);
  useArrowKeys(at, total, onStep);
  // Someone may open a link to another step of this replay.
  useEffect(() => setAt(total ? Math.min(stepIn(hash), total - 1) : stepIn(hash)), [hash, total]);
  useEffect(() => {
    api<Replay>(`/replays/${id}`).then((r) => {
      setReplay(r);
      setAt((i) => Math.min(i, Math.max(0, r.run.steps.length - 1)));
    }, (e: Error) => setError(e.message));
  }, [id]);

  if (error) {
    return <><Header /><main id="main" className="page narrow"><h1>This replay will not open</h1><p>{error}</p><Link href="/">Go to the home page</Link></main></>;
  }
  if (!replay || !steps) return <p className="loading">Loading the replay…</p>;
  const { run } = replay;
  return (
    <div className="workspace">
      <header className="room-header">
        <Link href="/" className="brand">CollabCode</Link>
        <h1>{replay.title}</h1>
        <span className="muted">Run by {run.ranBy}, {ago(replay.createdAt)}. {endingText(run.ending)}.</span>
        <span className="grow" />
        <OpenRoom room={{ title: replay.title, language: run.language, source: run.source }}>Open this code in a room</OpenRoom>
      </header>
      <main id="main" className="panes">
        <section className="pane code" aria-label="Code"><Listing source={run.source} line={run.steps[at]?.line ?? null} wrong={steps.findings.some((f) => f.step === at)} /></section>
        <section className="pane" aria-label="Values at this step"><Values steps={steps} at={at} onStep={onStep} /></section>
        <section className="pane side" aria-label="Notes">
          <h2>Notes</h2>
          {replay.notes.length ? <NoteList notes={replay.notes} onStep={onStep} /> : <p className="muted">Nobody left a note on this run.</p>}
        </section>
      </main>
      {total > 0 && <section className="tape" aria-label="Steps"><Stepper steps={steps} at={at} onStep={onStep} /><Tape steps={steps} at={at} onStep={onStep} notes={replay.notes} /></section>}
    </div>
  );
}
