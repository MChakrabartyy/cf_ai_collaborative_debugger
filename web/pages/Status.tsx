import { useEffect, useState } from 'react';
import { ApiError } from '../api';
import { useTitle } from '../router';
import { Page } from '../ui';

interface Part { ok: boolean; ms: number }
interface Health { ok: boolean; database: Part; rooms: Part; checkedAt: number }

export function Status() {
  useTitle('Status');
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const load = () => {
    setError('');
    // This page wants the answer even when it is bad news, so it skips the shared helper.
    fetch('/api/health').then(async (r) => (r.status === 429 ? Promise.reject(new ApiError(429, 'You have checked a lot. Wait a minute.')) : setHealth(await r.json())))
      .catch((e) => setError(e instanceof ApiError ? e.message : 'We could not reach CollabCode at all. It may be down, or you may be offline.'));
  };
  useEffect(load, []);
  const row = (name: string, part?: Part) => part && <li><span className={part.ok ? 'state good' : 'state bad'}>{part.ok ? 'Working' : 'Not working'}</span> {name} <span className="muted">answered in {part.ms} ms</span></li>;
  return (
    <Page narrow>
      <h1>{error ? 'No answer' : !health ? 'Checking…' : health.ok ? 'Everything is working' : 'Something is not working'}</h1>
      {error && <p role="alert">{error}</p>}
      {health && !error && (
        <>
          <ul className="status">
            {row('Rooms and live typing', health.rooms)}
            {row('Accounts and replays', health.database)}
          </ul>
          <p className="muted">Checked just now from your browser, {new Date(health.checkedAt).toLocaleTimeString()}. We do not keep a history of outages.</p>
        </>
      )}
      <button type="button" className="button plain" onClick={load}>Check again</button>
    </Page>
  );
}
