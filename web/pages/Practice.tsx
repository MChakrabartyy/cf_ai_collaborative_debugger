import { useState } from 'react';
import { PRACTICE } from '../../shared/practice';
import type { Language } from '../../shared/trace';
import { Listing } from '../player';
import { useTitle } from '../router';
import { languageName, OpenRoom, Page } from '../ui';

const levels = { first: 'Good first one', middle: 'Takes a few steps', hard: 'Easy to miss' } as const;

export function Practice() {
  useTitle('Practice bugs');
  const [language, setLanguage] = useState<Language | 'all'>('all');
  const bugs = PRACTICE.filter((b) => language === 'all' || b.language === language);
  return (
    <Page>
      <h1>Practice bugs</h1>
      <p className="lead">Each program runs, but prints the wrong thing. Open one with a friend and find the step where it goes wrong.</p>
      <div className="filter" role="group" aria-label="Language">
        {(['all', 'javascript', 'python'] as const).map((l) => (
          <button key={l} type="button" aria-pressed={language === l} onClick={() => setLanguage(l)}>{l === 'all' ? 'Both' : languageName[l]}</button>
        ))}
      </div>
      <ul className="bugs">
        {bugs.map((bug) => (
          <li key={bug.slug}>
            <div>
              <h2>{bug.title}</h2>
              <p>{bug.symptom}</p>
              <p className="meta">{languageName[bug.language]}. {levels[bug.level]}.</p>
              <OpenRoom room={{ practice: bug.slug }}>Open in a room</OpenRoom>
            </div>
            <Listing source={bug.source} line={null} />
          </li>
        ))}
      </ul>
    </Page>
  );
}
