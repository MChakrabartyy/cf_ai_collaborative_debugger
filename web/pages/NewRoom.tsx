import { useState } from 'react';
import { MAX_SOURCE_LENGTH, type Language } from '../../shared/trace';
import { createRoom } from '../api';
import { go, Link, useTitle } from '../router';
import { Page } from '../ui';

export function NewRoom() {
  useTitle('New room');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Page narrow>
      <h1>Open a room</h1>
      <p>You get a link to share. Whoever has the link can join, and nobody else can find the room.</p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setBusy(true);
          createRoom({
            title: String(data.get('title')).trim() || undefined,
            language: data.get('language') as Language,
            source: String(data.get('source')),
          }).then(go, (e: Error) => {
            setError(e.message);
            setBusy(false);
          });
        }}
      >
        <label>What are you trying to find out? <small>You can change this later.</small>
          <input name="title" maxLength={80} placeholder="Why is the total wrong?" />
        </label>
        <fieldset>
          <legend>Language</legend>
          <label className="choice"><input type="radio" name="language" value="javascript" defaultChecked /> JavaScript</label>
          <label className="choice"><input type="radio" name="language" value="python" /> Python</label>
        </fieldset>
        <label>Code <small>Paste it now, or start with an empty file.</small>
          <textarea name="source" rows={12} spellCheck={false} maxLength={MAX_SOURCE_LENGTH} className="mono" />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="button" disabled={busy}>{busy ? 'Opening…' : 'Open room'}</button>
      </form>
      <p>No code at hand? <Link href="/practice">Start from a practice bug.</Link></p>
    </Page>
  );
}
