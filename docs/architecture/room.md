# Room

Layer: server

One Durable Object for each room, with its own SQLite. It holds the shared text, the last 20 runs, the notes, the suggested changes and the three keys, and it keeps the live connections.

**Files:** `server/room.ts`, `server/presence.ts`

**Talks to**
- The [website](website.md), over a WebSocket and HTTP
- The [MCP server](mcp-server.md), which calls the same HTTP routes
- [Accounts and replays](accounts-and-replays.md), where a shared run is copied to
- [Limits](limits.md), before it stores a run, a note, a change or a replay

**How typing is kept:** Yjs merges edits in any order. Updates are written together once a second, and packed into one after 50 writes or 1.5 MB, which drops the text that was deleted.

**How it is passed on:** typing and cursors go out together, at most once every 50 ms, whoever they come from. Watchers' cursors wait up to a second. So the work depends on how many people are here and not on how much each one sends.

**How runs are kept:** packed with gzip, because a recording repeats itself.

**Who is here:** cursors and names are passed on and never stored. A connection can only speak for itself: its number belongs to one browser tab, and anything else in the message is dropped.

**When it fails**
- The object is moved or restarted: it reads the text back from SQLite, and browsers reconnect with what they have.
- Up to a second of typing is not written yet: the browsers still hold it and send it again when they reconnect.
- Too many people: 40 fit, and watch links can fill only 25 of those places. The owner has 5 more, to get in and reset a link that was shared too widely.
- No storage left: runs and notes are refused with a message, and typing is refused for a minute at a time. What is stored stays, and links can still be reset.
- Somebody sends far more than a person types: that connection is closed. A watch link gets a lower limit than an edit link.
- Nobody comes for 90 days: an alarm deletes the room and its replays.

See [One Durable Object per room](decisions/one-object-per-room.md) and [The key is in the link](decisions/key-in-the-link.md).
