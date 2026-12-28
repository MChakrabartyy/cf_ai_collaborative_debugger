import { useState } from 'react';
import { MAX_SOURCE_LENGTH, type Language } from '../../shared/trace';
import { createRoom } from '../api';
import { go, Link, useTitle } from '../router';
import { Page } from '../ui';

/** Broken on purpose, so that pressing Run shows something straight away. */
const STARTERS: Record<Language, string> = {
  javascript: `const minutes = ["45", 30, 25];

let total = 0;
for (const m of minutes) {
  total = total + m;
}
console.log(total + " minutes"); // It should be 100.
`,
  python: `minutes = [45, 30, 25]

total = 0
for m in minutes:
    total = m
print(total, "minutes")  # It should be 100.
`,
};
const isStarter = (code: string) => Object.values(STARTERS).includes(code);

export function RoomForm({ withTitle }: { withTitle?: boolean }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState<Language>('javascript');
  const [source, setSource] = useState(STARTERS.javascript);
  const pick = (l: Language) => {
    setLanguage(l);
    if (isStarter(source) || !source.trim()) setSource(STARTERS[l]);
  };
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        const title = String(new FormData(e.currentTarget).get('title') ?? '').trim();
        setBusy(true);
        createRoom({ title: title || undefined, language, source }).then(go, (e: Error) => {
          setError(e.message);
          setBusy(false);
        });
      }}
    >
      {withTitle && (
        <label>What are you trying to find out? <small>Optional</small>
          <input name="title" maxLength={80} placeholder="Why is the total wrong?" />
        </label>
      )}
      <fieldset>
        <legend>Language</legend>
        <label className="choice"><input type="radio" name="language" checked={language === 'javascript'} onChange={() => pick('javascript')} /> JavaScript or TypeScript</label>
        <label className="choice"><input type="radio" name="language" checked={language === 'python'} onChange={() => pick('python')} /> Python</label>
      </fieldset>
      <label>Code <small>{isStarter(source) ? 'This one has a bug in it. Paste over it, or go and find it.' : ''}</small>
        <textarea rows={withTitle ? 12 : 9} spellCheck={false} maxLength={MAX_SOURCE_LENGTH} className="mono" value={source} onChange={(e) => setSource(e.target.value)} onFocus={(e) => isStarter(source) && e.target.select()} />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="button" disabled={busy}>{busy ? 'Opening…' : 'Open this in a room'}</button>
    </form>
  );
}

export function NewRoom() {
  useTitle('New room');
  return (
    <Page narrow title="Open a room" lead="You get a link to share. Whoever has it can join, and nobody else can find the room.">
      <RoomForm withTitle />
      <p>No code at hand? <Link href="/practice">Start from a practice bug.</Link></p>
    </Page>
  );
}
