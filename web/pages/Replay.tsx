import { useCallback, useEffect, useState } from 'react';
import { endingText, type Replay } from '../../shared/api';
import { api } from '../api';
import { Ide } from '../ide';
import { inlineValues, Listing, NoteList, useArrowKeys, useSteps } from '../player';
import { go, Link, useHash, useTitle } from '../router';
import { ago, languageName, Mark, OpenRoom, Page } from '../ui';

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
    return <Page narrow title="This replay will not open"><p>{error}</p><Link href="/">Go to the home page</Link></Page>;
  }
  if (!replay || !steps) return <p className="loading">Loading the replay…</p>;
  const { run } = replay;
  const line = run.steps[at]?.line ?? (run.ending.kind === 'error' ? run.ending.line : null);
  return (
    <main className="workspace">
      <Ide
        title={(
          <>
            <Link href="/" className="ide-home" aria-label="CollabCode home"><Mark /></Link>
            <h1>{replay.title}</h1>
            <OpenRoom room={{ title: replay.title, language: run.language, source: run.source }}>Open in a room</OpenRoom>
          </>
        )}
        tabs={<span><em>{run.language === 'python' ? 'PY' : 'JS'}</em>main.{run.language === 'python' ? 'py' : 'js'}</span>}
        code={<Listing source={run.source} language={run.language} line={line} wrong={steps.findings.some((f) => f.step === at) || total === 0} inline={total > 0 ? inlineValues(steps, at) : ''} />}
        steps={steps}
        at={at}
        onStep={onStep}
        marks={replay.notes}
        notes={<><h3>Notes on this run</h3>{replay.notes.length ? <NoteList notes={replay.notes} onStep={onStep} /> : <p className="ide-none">Nobody left a note on this run.</p>}</>}
        head={<span className="ending">{endingText(run.ending)}</span>}
        status={() => <><span className="live">Replay</span><span>Run by {run.ranBy}, {ago(replay.createdAt)}</span><span className="end">{line ? `Ln ${line}` : ''}</span><span>{languageName[run.language]}</span></>}
      />
    </main>
  );
}
