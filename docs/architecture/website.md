# Website

Layer: browser

Everything a person sees: the home page, the room with its editor and player, practice bugs, replays and the API docs. React and CodeMirror, built by Vite into static files that Cloudflare serves without starting the Worker. Only links to rooms and replays, and addresses that do not exist, go through it.

**Files:** `web/App.tsx`, `web/pages/`, `web/room/`, `web/ide.tsx` (the editor layout), `web/player.tsx`, `web/live.ts`

**Talks to**
- The [runner](runner.md), when somebody presses Run
- The [room](room.md), over a WebSocket for typing and cursors and over HTTP for the rest
- The [checks](checks.md), which read a [recording](recording.md) here in the page
- [Ask Claude](ask-claude.md), when a visitor has put in a key

**When it fails**
- Connection lost: typing goes on in the local copy. `web/live.ts` reconnects and Yjs merges both sides.
- Events missed while away: `web/room/useRoom.ts` loads the room again after every reconnect.
- Storage refused, as in some private windows: the room works, but is not listed under My rooms.
