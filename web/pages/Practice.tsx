import { useState } from 'react';
import { PRACTICE, type PracticeBug } from '../../shared/practice';
import type { Language } from '../../shared/trace';
import { Listing } from '../player';
import { useTitle } from '../router';
import { languageName, OpenRoom, Page } from '../ui';

const levels = { first: 'Good first one', middle: 'Takes a few steps', hard: 'Easy to miss' } as const;

const Outcome = ({ bug }: { bug: PracticeBug }) => (
  <dl className="outcome">
    <div className="got"><dt>Prints</dt><dd>{bug.printed}</dd></div>
    <div><dt>Should print</dt><dd>{bug.expected.join(' ')}</dd></div>
  </dl>
);

export function BugCards({ bugs }: { bugs: PracticeBug[] }) {
  return (
    <ul className="bugs">
      {bugs.map((bug) => (
        <li key={bug.slug}>
          <Listing source={bug.source} language={bug.language} line={null} />
          <p className="meta">{languageName[bug.language]}. {levels[bug.level]}.</p>
          <h2>{bug.title}</h2>
          <p>{bug.symptom}</p>
          <Outcome bug={bug} />
          <OpenRoom room={{ practice: bug.slug }} className="button small">Open in a room</OpenRoom>
        </li>
      ))}
    </ul>
  );
}

export function Practice() {
  useTitle('Practice bugs');
  const [language, setLanguage] = useState<Language | 'all'>('all');
  const bugs = PRACTICE.filter((b) => language === 'all' || b.language === language);
  return (
    <Page title="Practice bugs" lead="Open one with a friend and find the step where it goes wrong.">
      <div className="filter" role="group" aria-label="Language">
        {(['all', 'javascript', 'python'] as const).map((l) => (
          <button key={l} type="button" aria-pressed={language === l} onClick={() => setLanguage(l)}>{l === 'all' ? `All ${PRACTICE.length}` : languageName[l]}</button>
        ))}
      </div>
      <BugCards bugs={bugs} />
    </Page>
  );
}
