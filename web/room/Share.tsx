import { useEffect, useState } from 'react';
import type { RoomLinks, RoomView } from '../../shared/api';
import type { Run } from '../../shared/trace';
import type { api } from '../api';
import { CopyField, Dialog } from '../ui';

type Call = <T>(path: string, options?: Parameters<typeof api>[1]) => Promise<T>;

export function Share({ room, run, call, onClose }: { room: RoomView; run: Run | null; call: Call; onClose: () => void }) {
  const [links, setLinks] = useState<RoomLinks | null>(null);
  const [replay, setReplay] = useState('');
  const [error, setError] = useState('');
  const fail = (e: Error) => setError(e.message);
  useEffect(() => void call<RoomLinks>('/links').then(setLinks, fail), [call]);
  const url = (key: string) => `${location.origin}/r/${room.id}#k=${key}`;
  const reset = (which: 'edit' | 'watch') => call<RoomLinks>(`/links/${which}/reset`, { method: 'POST' }).then(setLinks, fail);
  return (
    <Dialog title="Share this room" onClose={onClose}>
      {error && <p role="alert" className="error">{error}</p>}
      {links && (
        <>
          <CopyField label="Edit link" help="Can type, run and leave notes" value={url(links.edit)} />
          <CopyField label="Watch-only link" help="Can step through runs and read notes" value={url(links.watch)} />
        </>
      )}
      <h3>Share one run</h3>
      {replay ? <CopyField label="Replay link" help="Anyone with this address can step through it" value={replay} /> : (
        <>
          <p>A replay is a page with run {run ? run.number : ''} and its notes. It does not give access to the room.</p>
          <button type="button" className="button plain" disabled={!run || run.steps.length === 0}
            onClick={() => call<{ id: string }>(`/runs/${run!.id}/replay`, { method: 'POST' }).then((r) => setReplay(`${location.origin}/replay/${r.id}`), fail)}>
            {run ? `Make a replay of run ${run.number}` : 'Run the code first'}
          </button>
        </>
      )}
      {room.role === 'owner' && (
        <>
          <h3>You made this room</h3>
          <p>Resetting a link disconnects everyone who used the old one.</p>
          <div className="actions">
            <button type="button" className="button plain" onClick={() => reset('edit')}>Reset the edit link</button>
            <button type="button" className="button plain" onClick={() => reset('watch')}>Reset the watch link</button>
            <button type="button" className="button danger" onClick={() => confirm('Delete this room, its runs and its replays for everyone? This cannot be undone.') && call('', { method: 'DELETE' }).catch(fail)}>Delete room</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
