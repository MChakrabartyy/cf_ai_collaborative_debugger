import type { ReactNode } from 'react';
import { useTitle } from '../router';
import { Page } from '../ui';

const site = location.origin;

const TOOLS: [string, string][] = [
  ['open_room', 'Makes a room from code or a practice bug, and gives back the links'],
  ['read_room', 'Shows the code, runs, notes and suggested changes'],
  ['read_steps', 'Shows what every variable held, 60 steps at a time, and what the checks found'],
  ['find_change', 'Lists each step where one variable got a new value'],
  ['add_note', 'Pins a note to a step'],
  ['propose_change', 'Suggests an edit, which waits until a person accepts it'],
  ['list_practice_bugs', 'Lists the practice bugs'],
  ['get_practice_bug', 'Gives the code of one, and its answer if asked'],
];

const CALLS: [string, string, string, ReactNode][] = [
  ['POST', '/api/rooms', 'none', 'Makes a room. Send title, language and source, or only practice. Gives back id, ownerKey, editKey and watchKey.'],
  ['GET', '/api/rooms/:id', 'watch', 'The code, the list of runs, notes and changes.'],
  ['PATCH', '/api/rooms/:id', 'edit', 'Changes title or language.'],
  ['DELETE', '/api/rooms/:id', 'owner', 'Deletes the room and its replays.'],
  ['GET', '/api/rooms/:id/links', 'edit', 'The current edit and watch keys.'],
  ['POST', '/api/rooms/:id/links/:which/reset', 'owner', 'Replaces the edit or watch key and disconnects whoever used the old one.'],
  ['GET', '/api/rooms/:id/runs/:run', 'watch', 'One run with all its steps. Use latest for the newest.'],
  ['POST', '/api/rooms/:id/runs', 'edit', 'Stores a run that you recorded.'],
  ['POST', '/api/rooms/:id/runs/:run/replay', 'edit', 'Shares a run as a public replay and gives back its id.'],
  ['POST', '/api/rooms/:id/notes', 'edit', 'Adds a note. Send by, text, runId and step, where 0 is the first step.'],
  ['DELETE', '/api/rooms/:id/notes/:note', 'edit', 'Deletes a note.'],
  ['POST', '/api/rooms/:id/changes', 'edit', 'Suggests a change. Send by, why, find and replace. The find text must appear exactly once.'],
  ['POST', '/api/rooms/:id/changes/:change', 'edit', 'Accepts or declines a change. Send by and decision.'],
  ['GET', '/api/replays/:id', 'none', 'A replay with its run and notes.'],
  ['GET', '/api/practice', 'none', 'The practice bugs. Add /:slug for the code.'],
  ['GET', '/api/health', 'none', 'Whether everything is working.'],
];

export function Docs() {
  useTitle('API and MCP');
  return (
    <Page>
      <h1>API and MCP</h1>
      <p className="lead">Everything a room does on screen is also an API call. Assistants get the same through MCP, minus the parts that should stay with people.</p>

      <h2 id="mcp">Connect an assistant</h2>
      <p>The MCP server is at <code>{site}/mcp</code>. It needs no key. In Claude Code:</p>
      <pre tabIndex={0}>{`claude mcp add --transport http collabcode ${site}/mcp`}</pre>
      <p>In other apps, add it as a remote MCP server with that address. Then paste a room link into the conversation. The assistant can do what the link allows, so give it the watch-only link if it should only read.</p>
      <table>
        <thead><tr><th>Tool</th><th>What it does</th></tr></thead>
        <tbody>{TOOLS.map(([name, text]) => <tr key={name}><td><code>{name}</code></td><td>{text}</td></tr>)}</tbody>
      </table>
      <p>No tool runs code, accepts a change or deletes anything. Those stay in the room, with people.</p>

      <h2 id="api">Use the API</h2>
      <p>Make a room from a script, for example when a test fails:</p>
      <pre tabIndex={0}>{`curl ${site}/api/rooms \\
  -H 'Content-Type: application/json' \\
  -d '{"title": "Why does the total fail?", "language": "python", "source": "print(1 + 1)"}'`}</pre>
      <p>The answer has an <code>id</code> and three keys. The link to share is <code>{site}/r/ID#k=KEY</code>. For later calls, send a key like this:</p>
      <pre tabIndex={0}>{`curl ${site}/api/rooms/ID/runs/latest -H 'Authorization: Bearer KEY'`}</pre>
      <div className="wide">
        <table>
          <thead><tr><th>Call</th><th>Key</th><th>What it does</th></tr></thead>
          <tbody>
            {CALLS.map(([method, path, key, text]) => (
              <tr key={method + path}><td><code><b>{method}</b> {path}</code></td><td>{key}</td><td>{text}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>Errors and limits</h2>
      <p>An error comes back as <code>{'{"error": "a sentence you can show"}'}</code> with a matching status. A missing room and a wrong key both give 404. You can make 240 requests and 20 rooms a minute, and 60 rooms a day. On a day when half of all new rooms are gone, that becomes 5. Past that you get 429.</p>
    </Page>
  );
}
