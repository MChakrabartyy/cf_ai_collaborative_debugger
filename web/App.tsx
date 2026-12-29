import { lazy, Suspense } from 'react';
import { Account } from './pages/Account';
import { Docs } from './pages/Docs';
import { Home } from './pages/Home';
import { Limits, NotFound, Privacy } from './pages/Plain';
import { NewRoom } from './pages/NewRoom';
import { Practice } from './pages/Practice';
import { ReplayPage } from './pages/Replay';
import { Rooms } from './pages/Rooms';
import { Status } from './pages/Status';
import { useHash, usePath } from './router';
import { Page } from './ui';

// The editor is the heaviest part, so other pages load without it.
const Room = lazy(() =>
  import('./room/Room').catch(() => {
    // An update replaces the files, so a page opened before it asks for one that is gone. Loading the page again fixes that.
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (visit?.type !== 'reload') {
      location.reload();
      return new Promise<never>(() => {});
    }
    return { default: RoomDidNotLoad };
  }),
);

function RoomDidNotLoad(_: { id: string; link: string }) {
  return (
    <Page narrow title="The room did not load">
      <p>Your work is safe. Check your connection, then try again.</p>
      <button className="button" onClick={() => location.reload()}>Try again</button>
    </Page>
  );
}

export function App() {
  const path = usePath().replace(/\/$/, '') || '/';
  const key = new URLSearchParams(useHash()).get('k') ?? '';
  const room = path.match(/^\/r\/(\w{10})$/);
  if (room) {
    return (
      <Suspense fallback={<p className="loading">Opening the room…</p>}>
        <Room key={`${room[1]} ${key}`} id={room[1]!} link={key} />
      </Suspense>
    );
  }
  const replay = path.match(/^\/replay\/(\w+)$/);
  if (replay) return <ReplayPage key={replay[1]} id={replay[1]!} />;
  switch (path) {
    case '/': return <Home />;
    case '/new': return <NewRoom />;
    case '/practice': return <Practice />;
    case '/rooms': return <Rooms />;
    case '/docs': return <Docs />;
    case '/limits': return <Limits />;
    case '/privacy': return <Privacy />;
    case '/status': return <Status />;
    case '/account': return <Account />;
    default: return <NotFound />;
  }
}
