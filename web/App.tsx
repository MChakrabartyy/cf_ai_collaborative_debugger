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

// The editor is the heaviest part, so other pages load without it.
const Room = lazy(() => import('./room/Room'));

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
