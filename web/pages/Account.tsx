import { useState } from 'react';
import { api, forgetSaves } from '../api';
import { useTitle } from '../router';
import { Page, useMe } from '../ui';

export function Account() {
  useTitle('Account');
  const me = useMe();
  const [error, setError] = useState(new URLSearchParams(location.search).get('signin') === 'failed' ? 'GitHub did not finish signing you in. Try again.' : '');
  const act = (path: string, method: string) => api(path, { method }).then(() => {
    if (method === 'DELETE') forgetSaves();
    location.assign('/');
  }, (e: Error) => setError(e.message));
  return (
    <Page narrow>
      <h1>Account</h1>
      {error && <p role="alert" className="error">{error}</p>}
      {!me ? <p>Loading…</p> : me.user ? (
        <>
          <p>You are signed in as <strong>{me.user.name ?? me.user.login}</strong> on GitHub.</p>
          <p>Your account holds your GitHub name and the list of rooms you have opened.</p>
          <div className="actions">
            <a className="button plain" href="/api/me/export">Download my data</a>
            <button type="button" className="button plain" onClick={() => act('/auth/sign-out', 'POST')}>Sign out</button>
          </div>
          <h2>Delete my account</h2>
          <p>This removes your name and your list of rooms straight away. Rooms stay, because other people may be using them. To delete a room, open it and choose Share.</p>
          <button type="button" className="button danger" onClick={() => confirm('Delete your account? This cannot be undone.') && act('/me', 'DELETE')}>Delete my account</button>
        </>
      ) : (
        <>
          <p>You do not need an account. Rooms, runs, notes and replays all work with only a link.</p>
          {me.signIn ? (
            <>
              <p>Signing in does one thing: it keeps your list of rooms, so you can find them on another computer. We ask GitHub for your public name and nothing else.</p>
              <a className="button" href="/api/auth/github">Sign in with GitHub</a>
            </>
          ) : <p>Sign-in is not available yet.</p>}
        </>
      )}
    </Page>
  );
}
