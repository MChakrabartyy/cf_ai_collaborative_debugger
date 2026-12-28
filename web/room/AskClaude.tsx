import { useState } from 'react';
import type { Run } from '../../shared/trace';
import type { Reply } from '../assistant';
import { MODEL, SAMPLE } from '../sample';
import { Dialog } from '../ui';

/** Kept in the open page only. It is not stored anywhere and goes on reload. */
let keyInMemory = '';

export function AskClaude({ run, at, onReply, onClose }: { run: Run; at: number; onReply: (reply: Reply) => Promise<void>; onClose: () => void }) {
  const [key, setKey] = useState(keyInMemory);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ask = async () => {
    keyInMemory = key.trim();
    setBusy(true);
    setError('');
    try {
      const { askClaude } = await import('../assistant');
      await onReply(await askClaude(keyInMemory, run, at, question.trim()));
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Ask Claude about step ${at + 1}`} onClose={onClose}>
      <form className="form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <label>Your question <small>Leave it empty to ask what went wrong.</small>
          <textarea rows={2} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <label>Your Anthropic API key
          <input type="password" className="mono" required autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
        <p>
          Your browser sends the code and the nearby steps straight to Anthropic, who charge your account. CollabCode never sees the key, and it
          is forgotten when you reload. <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">Get a key</a>
        </p>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="button" disabled={busy || !key.trim()}>{busy ? 'Claude is reading the steps…' : 'Ask'}</button>
      </form>
      {!key && (
        <div className="sample">
          <p><strong>Sample answer</strong> written for the cart practice bug, not for your code</p>
          <p>“{SAMPLE.question}”</p>
          <p>{SAMPLE.answer}</p>
          <pre><del>{SAMPLE.find}</del>{'\n'}<ins>{SAMPLE.replace}</ins></pre>
        </div>
      )}
      <small>Uses {MODEL}. The answer is added as a note that everyone in the room can read.</small>
    </Dialog>
  );
}
