import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { endingText, type Change, type Note, type RunSummary } from '../../shared/api';
import { firstDifference } from '../../shared/explain';
import { practiceBySlug } from '../../shared/practice';
import type { Language, Run } from '../../shared/trace';
import { saveName, savedName } from '../api';
import { Ide } from '../ide';
import { inlineValues, Listing, NoteList, useArrowKeys, useSteps } from '../player';
import type { Reply } from '../assistant';
import { Link, useTitle } from '../router';
import { preparePython, runCode } from '../runner';
import { ago, Mark, Page, useMe } from '../ui';
import { AskClaude } from './AskClaude';
import { createEditor, type Editor } from './editor';
import { Share } from './Share';
import { useRoom, type Person } from './useRoom';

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
  /** Kept here because the notes panel comes and goes. */
  const [draft, setDraft] = useState('');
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
  const inline = steps && total > 0 ? inlineValues(steps, at) : '';
  useEffect(() => editor.current?.show(matches ? line : null, wrong, inline), [matches, line, wrong, inline, editorReady]);
  const viewingOld = asRun && run !== null && !matches;
  // Once the code and the run are the same again, the next edit must not bring the old code back over the editor.
  useEffect(() => { if (matches) setAsRun(false); }, [matches]);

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
      <Page narrow title={room.gone ? 'This room was deleted' : 'This room will not open'}>
        <p>{room.gone ? 'Its owner deleted it, along with its runs and replays.' : room.error}</p>
        <Link href="/new" className="button">Open a new room</Link>
      </Page>
    );
  }
  if (!view) return <p className="loading">Opening the room…</p>;
  if (!name) return <Join title={view.title} watch={!canEdit} onJoin={(n) => { saveName(n); setName(n); }} />;

  const others = people.filter((p) => p.client !== live?.doc.clientID);
  const online = live?.status === 'online' && live.synced;
  const saving = room.gone === 'link-reset' ? 'This link was reset. Ask for the new one.'
    : live?.status === 'offline' ? 'Your typing is kept here and sent when you are back.'
    : !live || !live.synced ? ''
    : live.saved ? 'Saved' : 'Saving…';
  const file = `${view.practice ?? 'main'}.${view.language === 'python' ? 'py' : 'js'}`;
  const mine = people.find((p) => p.client === live?.doc.clientID)?.color;
  const follow = (p: Person) => setFollowing(following === p.client ? null : p.client);
  const where = (p: Person) => {
    const theirs = view.runs.find((r) => r.id === p.runId);
    return theirs ? `Step ${p.step + 1} of run ${theirs.number}` : 'Reading the code';
  };

  return (
    <main className="workspace">
      <Ide
        title={(
          <>
            <Link href="/" className="ide-home" aria-label="CollabCode home"><Mark /></Link>
            <Title title={view.title} canEdit={canEdit} onSave={(title) => call('', { method: 'PATCH', body: { title } }).catch(fail)} />
            <ul className="people" aria-label="People here">
              <li><span className="who" style={{ background: mine }} title={`${name} (you)`}>{initial(name)}<span className="sr">{name} (you)</span></span></li>
              {others.slice(0, MAX_FACES).map((p) => (
                <li key={p.client}>
                  <button type="button" className="who" style={{ background: p.color }} title={`${p.name}. ${where(p)}. Press to follow.`} aria-pressed={following === p.client} aria-label={`Follow ${p.name}`} onClick={() => follow(p)}>{initial(p.name)}</button>
                </li>
              ))}
              {others.length > MAX_FACES && <li><span className="who more">+{others.length - MAX_FACES}</span></li>}
            </ul>
            {canEdit && <button type="button" className="button plain" onClick={() => setSharing(true)}>Share</button>}
            {canEdit && <button type="button" className="button run" disabled={!!busy || !editorReady} onClick={runNow} title="Ctrl or Cmd + Enter">{busy ? 'Running…' : 'Run'}</button>}
          </>
        )}
        tabs={(
          <>
            <button type="button" aria-pressed={!viewingOld} onClick={() => setAsRun(false)}><em>{view.language === 'python' ? 'PY' : 'JS'}</em>{file}</button>
            {run && !matches && editorReady && <button type="button" aria-pressed={viewingOld} title={`The code has been edited since run ${run.number}`} onClick={() => setAsRun(true)}>As it was in run {run.number}</button>}
          </>
        )}
        code={(
          <>
            {viewingOld && <Listing source={run.source} language={run.language} line={line} wrong={wrong} inline={inline} />}
            <div className="editor" ref={box} hidden={viewingOld} />
          </>
        )}
        steps={steps}
        at={at}
        onStep={onStep}
        empty={(
          <>
            <p className="said">{busy ? 'Recording…' : 'Nothing has run yet'}</p>
            {bug && <p>{bug.symptom} It should print <code>{bug.expected.join(' / ')}</code>.</p>}
            <p className="muted">{canEdit ? 'Press Run to record this program. Everyone in the room will see the same steps.' : 'Steps show up here as soon as someone with the edit link runs the code.'}</p>
          </>
        )}
        views={[
          { id: 'runs', label: 'Runs', icon: 'runs', body: (
            <>
              <h3>Runs</h3>
              {view.runs.length === 0 && <p className="ide-none">Each run is kept here, so you can go back to it.</p>}
              <ul className="ide-list">
                {[...view.runs].reverse().map((r) => (
                  <li key={r.id}><button type="button" aria-current={r.id === run?.id || undefined} onClick={() => { setFollowing(null); void open(r.id, 'start'); }}>
                    <strong>Run {r.number}</strong> <span>{r.ranBy}, {ago(r.startedAt)}</span><span>{endingText(r.ending)}, {r.stepCount} {r.stepCount === 1 ? 'step' : 'steps'}</span>
                  </button></li>
                ))}
              </ul>
            </>
          ) },
          { id: 'people', label: 'People', icon: 'people', body: (
            <>
              <h3>In this room</h3>
              <ul className="ide-list">
                <li><div><strong><i style={{ background: mine }} />{name} (you)</strong></div></li>
                {others.map((p) => (
                  <li key={p.client}><button type="button" aria-pressed={following === p.client} onClick={() => follow(p)}>
                    <strong><i style={{ background: p.color }} />{p.name}</strong><span>{where(p)}</span><span>{following === p.client ? 'You are following. Press to stop.' : 'Press to follow'}</span>
                  </button></li>
                ))}
              </ul>
              {others.length === 0 && <p className="ide-none">Nobody else is here. {canEdit ? 'Press Share to get a link for them.' : ''}</p>}
            </>
          ) },
        ]}
        marks={notes}
        waiting={notes.length + openChanges.length}
        notes={(
          <>
            {openChanges.map((c) => (
              <div key={c.id} className="change">
                <p><strong>{c.author}</strong> <span>suggests</span> {c.why}</p>
                <pre><del>{c.find}</del>{'\n'}<ins>{c.replace || '(nothing)'}</ins></pre>
                {canEdit && (
                  <div className="actions">
                    <button type="button" className="button small" onClick={() => decide(c, 'accept')}>Accept</button>
                    <button type="button" className="button plain small" onClick={() => decide(c, 'decline')}>Decline</button>
                  </div>
                )}
              </div>
            ))}
            <h3>{run ? `Notes on run ${run.number}` : 'Notes'}</h3>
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
            {notes.length === 0 && !steps?.findings.length && <p className="ide-none">{run ? 'Nobody has left a note on this run.' : 'Notes on a run show up here.'}</p>}
            {canEdit && (
              <NoteForm
                text={draft}
                onText={setDraft}
                label={run && total > 0 ? `Note on step ${at + 1}` : 'Note for the room'}
                {...(total > 0 ? { onAsk: () => setAsking(true) } : {})}
                onAdd={(text) => call<Note>('/notes', { body: { by: name, text, runId: run && total > 0 ? run.id : null, step: total > 0 ? at : null } }).then(put.note)}
                onError={fail}
              />
            )}
          </>
        )}
        head={run && (
          <>
            {versus && versus.step >= 0 && total > 0 && (
              <button type="button" className="quiet" onClick={() => onStep(Math.min(versus.step, total - 1))}>First differs from run {versus.number} at step {Math.min(versus.step, total - 1) + 1}</button>
            )}
            {versus?.step === -1 && <span>Same steps as run {versus.number}</span>}
            <span className="ending">{endingText(run.ending)}</span>
            <select aria-label="Run" value={run.id} onChange={(e) => { setFollowing(null); void open(e.target.value, 'start'); }}>
              {!view.runs.some((r) => r.id === run.id) && <option value={run.id}>Run {run.number}</option>}
              {view.runs.map((r) => <option key={r.id} value={r.id}>Run {r.number} by {r.ranBy}</option>)}
            </select>
          </>
        )}
        verdict={(
          <>
            {message && <p role="alert" className="verdict">{message}<button type="button" className="quiet" onClick={() => setMessage('')}>Close</button></p>}
            {busy === 'python' && <p className="verdict">The first Python run downloads Python, about 13 MB. After that it is quick.</p>}
            {bug && run && (
              <p className={solved ? 'verdict solved' : 'verdict'}>
                {solved ? <span><strong>That is right.</strong> {bug.answer.why}</span> : <span>It should print <code>{bug.expected.join(' / ')}</code>. It printed <code>{run.output.join(' / ').slice(0, 120) || 'nothing'}</code>.</span>}
              </p>
            )}
          </>
        )}
        status={(show) => (
          <>
            <button type="button" className={online ? 'live' : 'live off'} onClick={() => show('people')}>{online ? `Live, ${people.length} ${people.length === 1 ? 'person' : 'people'}` : live?.status === 'offline' ? 'Offline' : 'Connecting…'}</button>
            <span role="status">{saving}</span>
            {followed && <button type="button" onClick={() => setFollowing(null)}>Following {followed.name}. Stop</button>}
            <span className="end">{line ? `Ln ${line}` : ''}</span>
            {canEdit ? (
              <select aria-label="Language" value={view.language} onChange={(e) => call('', { method: 'PATCH', body: { language: e.target.value as Language } }).catch(fail)}>
                <option value="javascript">JavaScript / TypeScript</option>
                <option value="python">Python</option>
              </select>
            ) : <span>{view.language === 'python' ? 'Python' : 'JavaScript'}, watch only</span>}
          </>
        )}
      />
      {asking && run && <AskClaude run={run} at={at} onReply={keepReply} onClose={() => setAsking(false)} />}
      {sharing && <Share room={view} run={run} call={call} onClose={() => setSharing(false)} />}
    </main>
  );
}

const MAX_FACES = 5;
const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?';

function Join({ title, watch, onJoin }: { title: string; watch: boolean; onJoin: (name: string) => void }) {
  return (
    <Page narrow title={title} lead={watch ? 'You can watch this room and step through its runs.' : 'You can type, run the code and leave notes in this room.'}>
        <form className="form" onSubmit={(e) => { e.preventDefault(); const n = String(new FormData(e.currentTarget).get('name')).trim(); if (n) onJoin(n); }}>
          <label>Your name <small>Shown to the others in the room.</small>
            <input name="name" required maxLength={40} autoFocus autoComplete="given-name" />
          </label>
          <button className="button">Join the room</button>
        </form>
    </Page>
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

function NoteForm({ text, onText, label, onAsk, onAdd, onError }: { text: string; onText: (text: string) => void; label: string; onAsk?: () => void; onAdd: (text: string) => Promise<void>; onError: (e: Error) => void }) {
  return (
    <form className="note-form" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAdd(text).then(() => onText(''), onError); }}>
      <label>{label}<textarea rows={2} maxLength={2000} value={text} onChange={(e) => onText(e.target.value)} /></label>
      <div className="actions">
        <button className="button plain small" disabled={!text.trim()}>Add note</button>
        {onAsk && <button type="button" className="button plain small" onClick={onAsk}>Ask Claude</button>}
      </div>
    </form>
  );
}
