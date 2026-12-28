import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { endingText, type Change, type Note, type RunSummary } from '../../shared/api';
import { firstDifference } from '../../shared/explain';
import { practiceBySlug } from '../../shared/practice';
import type { Language, Run } from '../../shared/trace';
import { saveName, savedName } from '../api';
import { Listing, NoteList, Stepper, Tape, useArrowKeys, useSteps, Values } from '../player';
import type { Reply } from '../assistant';
import { Link, useTitle } from '../router';
import { preparePython, runCode } from '../runner';
import { Header, useMe } from '../ui';
import { AskClaude } from './AskClaude';
import { createEditor, type Editor } from './editor';
import { Share } from './Share';
import { useRoom } from './useRoom';

/** `link` is the key from the address. Another key is another way in, so the page starts again with it. */
export default function Room({ id, link: key }: { id: string; link: string }) {
  const [name, setName] = useState(savedName);
  const me = useMe();
  const room = useRoom(id, key, name, !!me?.user);
  const { view, live, people, call, getRun, put } = room;
  useTitle(view?.title ?? 'Room');

  const [run, setRun] = useState<Run | null>(null);
  const [at, setAt] = useState(0);
  const [following, setFollowing] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<'' | 'run' | 'python'>('');
  const [sharing, setSharing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [asRun, setAsRun] = useState(false);
  const [source, setSource] = useState('');
  const steps = useSteps(run);
  const total = run?.steps.length ?? 0;
  const canEdit = view ? view.role !== 'watch' : false;
  const fail = (e: Error) => setMessage(e.message);

  // ---- Which run and step is open -----------------------------------------

  const asked = useRef(0);
  const open = useCallback(async (runId: string, step: number | 'start') => {
    const mine = ++asked.current;
    try {
      const next = await getRun(runId);
      if (mine !== asked.current) return; // Something else was opened while this was loading.
      setRun(next);
      setAt(step === 'start' ? 0 : Math.max(0, Math.min(step, next.steps.length - 1)));
    } catch (e) {
      if (mine === asked.current) fail(e as Error);
    }
  }, [getRun]);
  const onStep = useCallback((i: number) => {
    setFollowing(null);
    setAt(i);
  }, []);
  useArrowKeys(at, total, onStep);

  // Open the newest run on arrival, and each new run as it comes in.
  const newest = view?.runs.at(-1)?.id;
  useEffect(() => {
    if (newest) void open(newest, 'start');
  }, [newest, open]);

  const followed = people.find((p) => p.client === following);
  useEffect(() => {
    if (followed?.runId) void open(followed.runId, followed.step);
  }, [followed?.runId, followed?.step, open]);
  useEffect(() => {
    if (following !== null && !followed) setFollowing(null);
  }, [following, followed]);
  useEffect(() => {
    live?.who.setLocalStateField('runId', run?.id ?? null);
    live?.who.setLocalStateField('step', at);
  }, [live, run?.id, at]);

  // ---- The editor ----------------------------------------------------------

  const box = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const start = useRef<() => void>(() => {});
  const language = view?.language;
  const synced = live?.synced ?? false;
  const [editorReady, setEditorReady] = useState(false);
  useEffect(() => {
    if (synced) setEditorReady(true);
    if (!live) setEditorReady(false);
  }, [synced, live]);
  useEffect(() => {
    if (!live || !box.current || !language || !editorReady) return;
    const made = createEditor(box.current, live, language, !canEdit, () => start.current());
    editor.current = made;
    const read = () => setSource(live.text.toString());
    read();
    live.text.observe(read);
    return () => {
      live.text.unobserve(read);
      made.destroy();
      editor.current = null;
    };
    // The language is changed in place below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, editorReady, canEdit]);
  useEffect(() => {
    if (language) editor.current?.setLanguage(language);
    // Start fetching Python early, since the first run has to wait for it.
    if (language === 'python' && canEdit) void preparePython().catch(() => {});
  }, [language, canEdit]);

  const matches = run !== null && run.source === source;
  const line = run?.steps[at]?.line ?? (run?.ending.kind === 'error' ? run.ending.line : null);
  const wrong = !!steps?.findings.some((f) => f.step === at) || (total === 0 && run?.ending.kind === 'error');
  useEffect(() => editor.current?.show(matches ? line : null, wrong), [matches, line, wrong, editorReady]);
  const viewingOld = asRun && run !== null && !matches;

  // ---- Doing things --------------------------------------------------------

  const runNow = async () => {
    if (!live || !view || busy) return;
    const text = live.text.toString();
    if (!text.trim()) return setMessage('There is no code to run yet.');
    setMessage('');
    setBusy(view.language === 'python' ? 'python' : 'run');
    try {
      const recording = await runCode(view.language, text);
      const summary = await call<RunSummary>('/runs', { body: { by: name, ...recording } });
      setFollowing(null);
      put.run(summary);
      await open(summary.id, 'start');
    } catch (e) {
      fail(e as Error);
    } finally {
      setBusy('');
    }
  };
  start.current = () => void (canEdit && runNow());

  const decide = (change: Change, decision: 'accept' | 'decline') =>
    call<Change>(`/changes/${change.id}`, { body: { by: name, decision } }).then((c) => {
      put.change(c);
      setMessage(c.status === 'outdated' ? 'The code has moved on, so this change no longer fits.' : c.status === 'accepted' ? 'Changed. Run it again to see the difference.' : '');
    }, fail);
  /** Claude's answer goes to the room like anyone's note, and its fix waits like anyone's change. */
  const keepReply = async (reply: Reply) => {
    if (!run) return;
    put.note(await call<Note>('/notes', { body: { by: 'Claude', text: reply.text, runId: run.id, step: reply.step, kind: 'assistant' } }));
    // A newer run may have opened since the question was asked, and the answer is about this one.
    asked.current++;
    setRun(run);
    onStep(reply.step);
    if (!reply.fix) return;
    // If the code has moved on, the fix no longer fits and the note is enough.
    await call<Change>('/changes', { body: { by: 'Claude', why: reply.text.slice(0, 500), ...reply.fix } }).then(put.change, () => {});
  };

  const [versus, setVersus] = useState<{ number: number; step: number } | null>(null);
  const before = run && view?.runs.filter((r) => r.number < run.number).at(-1);
  useEffect(() => {
    setVersus(null);
    if (!run || !before) return;
    let live = true;
    void getRun(before.id).then((old) => live && old.language === run.language && setVersus({ number: old.number, step: firstDifference(old, run) }), () => {});
    return () => void (live = false);
  }, [run, before?.id, getRun]);

  const bug = view?.practice ? practiceBySlug(view.practice) : undefined;
  const solved = bug && run?.ending.kind === 'finished' && run.output.join('\n') === bug.expected.join('\n');
  const notes = useMemo(() => (view?.notes ?? []).filter((n) => n.runId === null || n.runId === run?.id), [view?.notes, run?.id]);
  const openChanges = view?.changes.filter((c) => c.status === 'open') ?? [];

  // ---- Before the room is open --------------------------------------------

  if (room.error || room.gone === 'deleted') {
    return (
      <>
        <Header />
        <main id="main" className="page narrow">
          <h1>{room.gone ? 'This room was deleted' : 'This room will not open'}</h1>
          <p>{room.gone ? 'Its owner deleted it, along with its runs and replays.' : room.error}</p>
          <Link href="/new" className="button">Open a new room</Link>
        </main>
      </>
    );
  }
  if (!view) return <p className="loading">Opening the room…</p>;
  if (!name) return <Join title={view.title} watch={!canEdit} onJoin={(n) => { saveName(n); setName(n); }} />;

  const others = people.filter((p) => p.client !== live?.doc.clientID);
  const saving = room.gone === 'link-reset' ? 'This link was reset. Ask for the new one.'
    : live?.status === 'offline' ? 'Offline. Your typing is kept here and sent when you are back.'
    : !live || !live.synced ? 'Connecting…'
    : live.saved ? 'Saved' : 'Saving…';

  return (
    <div className="workspace">
      <header className="room-header">
        <Link href="/" className="brand">CollabCode</Link>
        <Title title={view.title} canEdit={canEdit} onSave={(title) => call('', { method: 'PATCH', body: { title } }).catch(fail)} />
        <span className="grow" />
        <ul className="people" aria-label="People here">
          <li><span className="who" style={{ background: people.find((p) => p.client === live?.doc.clientID)?.color }} />{name} (you)</li>
          {others.map((p) => (
            <li key={p.client}>
              <button type="button" className="quiet" aria-pressed={following === p.client} onClick={() => setFollowing(following === p.client ? null : p.client)}>
                <span className="who" style={{ background: p.color }} />{p.name}{following === p.client ? ', following' : ''}
              </button>
            </li>
          ))}
        </ul>
        {canEdit && <button type="button" className="button" onClick={() => setSharing(true)}>Share</button>}
      </header>

      <main id="main" className="panes">
        <section className="pane code" aria-label="Code">
          <div className="code-head">
            {canEdit ? (
              <select aria-label="Language" value={view.language} onChange={(e) => call('', { method: 'PATCH', body: { language: e.target.value as Language } }).catch(fail)}>
                <option value="javascript">JavaScript / TS</option>
                <option value="python">Python</option>
              </select>
            ) : <span>{view.language === 'python' ? 'Python' : 'JavaScript'}, watch only</span>}
            <span className="muted" role="status">{saving}</span>
            <span className="grow" />
            {run && !matches && editorReady && (
              <button type="button" className="quiet" onClick={() => setAsRun(!asRun)}>{viewingOld ? 'Back to the current code' : `Edited since run ${run.number}. See the code as it ran`}</button>
            )}
          </div>
          {viewingOld && <Listing source={run.source} line={line} wrong={wrong} />}
          <div className="editor" ref={box} hidden={viewingOld} />
        </section>

        <section className="pane" aria-label="Values at this step">
          {steps ? <Values steps={steps} at={at} onStep={onStep} /> : (
            <div className="values">
              <h2>Nothing has run yet</h2>
              <p>{canEdit ? 'Press Run to record this program. Everyone in the room will see the same steps.' : 'Steps show up here as soon as someone with the edit link runs the code.'}</p>
              {bug && <p>{bug.symptom} It should print <code>{bug.expected.join(' / ')}</code>.</p>}
            </div>
          )}
        </section>

        <section className="pane side" aria-label="Notes and changes">
          {bug && run && (
            <div className={solved ? 'practice solved' : 'practice'}>
              {solved ? <><strong>That is right.</strong> {bug.answer.why}</> : <>It should print <code>{bug.expected.join(' / ')}</code>. It printed <code>{run.output.join(' / ').slice(0, 120) || 'nothing'}</code>.</>}
            </div>
          )}
          {openChanges.map((c) => (
            <div key={c.id} className="change">
              <p><strong>{c.author}</strong> suggests: {c.why}</p>
              <pre><del>{c.find}</del>{'\n'}<ins>{c.replace || '(nothing)'}</ins></pre>
              {canEdit && (
                <div className="actions">
                  <button type="button" className="button small" onClick={() => decide(c, 'accept')}>Accept</button>
                  <button type="button" className="button plain small" onClick={() => decide(c, 'decline')}>Decline</button>
                </div>
              )}
            </div>
          ))}
          <h2>Notes</h2>
          {steps && steps.findings.length > 0 && (
            <ul className="notes">
              {steps.findings.slice(0, 6).map((f) => (
                <li key={f.rule + f.step}>
                  <div className="note-head"><strong>Built-in check</strong><button type="button" className="quiet" onClick={() => onStep(f.step)}>Step {f.step + 1}</button></div>
                  <p>{f.text}</p>
                </li>
              ))}
            </ul>
          )}
          {notes.length > 0 && <NoteList notes={notes} onStep={onStep} {...(canEdit ? { onRemove: (n: string) => void call(`/notes/${n}`, { method: 'DELETE' }).catch(fail) } : {})} />}
          {notes.length === 0 && !steps?.findings.length && <p className="muted">{run ? 'No notes on this run yet.' : 'Notes on a run show up here.'}</p>}
          {canEdit && (
            <NoteForm
              label={run && total > 0 ? `Note on step ${at + 1}` : 'Note for the room'}
              {...(total > 0 ? { onAsk: () => setAsking(true) } : {})}
              onAdd={(text) => call<Note>('/notes', { body: { by: name, text, runId: run && total > 0 ? run.id : null, step: total > 0 ? at : null } }).then(put.note)}
              onError={fail}
            />
          )}
        </section>
      </main>

      <section className="tape" aria-label="Recorded run">
        <div className="tape-head">
          {canEdit && <button type="button" className="button run" disabled={!!busy || !editorReady} onClick={runNow} title="Ctrl or Cmd + Enter">{busy === 'run' ? 'Running…' : busy === 'python' ? 'Running Python…' : 'Run'}</button>}
          {run && (
            <>
              <select aria-label="Run" value={run.id} onChange={(e) => { setFollowing(null); void open(e.target.value, 'start'); }}>
                {!view.runs.some((r) => r.id === run.id) && <option value={run.id}>Run {run.number}</option>}
                {view.runs.map((r) => <option key={r.id} value={r.id}>Run {r.number} by {r.ranBy}</option>)}
              </select>
              <span>{endingText(run.ending)}</span>
              {versus && versus.step >= 0 && total > 0 && (
                <button type="button" className="quiet" onClick={() => onStep(Math.min(versus.step, total - 1))}>First differs from run {versus.number} at step {Math.min(versus.step, total - 1) + 1}</button>
              )}
              {versus?.step === -1 && <span>Same steps as run {versus.number}</span>}
            </>
          )}
          {busy === 'python' && <span className="muted">The first run downloads Python, about 13 MB.</span>}
          {message && <span role="alert" className="tape-message">{message}</span>}
          <span className="grow" />
          {steps && total > 0 && <Stepper steps={steps} at={at} onStep={onStep} />}
        </div>
        {steps && total > 0 && <Tape steps={steps} at={at} onStep={onStep} notes={notes} />}
      </section>
      {asking && run && <AskClaude run={run} at={at} onReply={keepReply} onClose={() => setAsking(false)} />}
      {sharing && <Share room={view} run={run} call={call} onClose={() => setSharing(false)} />}
    </div>
  );
}

function Join({ title, watch, onJoin }: { title: string; watch: boolean; onJoin: (name: string) => void }) {
  return (
    <>
      <Header />
      <main id="main" className="page narrow">
        <h1>{title}</h1>
        <p>{watch ? 'You can watch this room and step through its runs.' : 'You can type, run the code and leave notes in this room.'}</p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const n = String(new FormData(e.currentTarget).get('name')).trim(); if (n) onJoin(n); }}>
          <label>Your name <small>Shown to the others in the room.</small>
            <input name="name" required maxLength={40} autoFocus autoComplete="given-name" />
          </label>
          <button className="button">Join the room</button>
        </form>
      </main>
    </>
  );
}

function Title({ title, canEdit, onSave }: { title: string; canEdit: boolean; onSave: (title: string) => void }) {
  const [draft, setDraft] = useState(title);
  useEffect(() => setDraft(title), [title]);
  if (!canEdit) return <h1>{title}</h1>;
  const save = () => (draft.trim() && draft.trim() !== title ? onSave(draft.trim()) : setDraft(title));
  return (
    <h1><input aria-label="Room title" value={draft} maxLength={80} size={Math.max(12, draft.length)} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></h1>
  );
}

function NoteForm({ label, onAsk, onAdd, onError }: { label: string; onAsk?: () => void; onAdd: (text: string) => Promise<void>; onError: (e: Error) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="note-form" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAdd(text).then(() => setText(''), onError); }}>
      <label>{label}<textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="actions">
        <button className="button plain small" disabled={!text.trim()}>Add note</button>
        {onAsk && <button type="button" className="button plain small" onClick={onAsk}>Ask Claude</button>}
      </div>
    </form>
  );
}
