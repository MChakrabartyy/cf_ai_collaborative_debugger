# One Durable Object per room

Layer: decision

**Context.** Live typing needs one place that sees every edit in order, and a room should cost nothing while nobody is in it.

**Choice.** Each [room](../room.md) is a Durable Object with its own SQLite. It sleeps between messages, and the WebSockets stay open while it does.

**Rejected**
- One server with all rooms in memory: it needs a machine that is always on, and one crash takes every room down.
- Edits stored in the shared database: every keystroke would be a query, and nobody would be told about it.

**Cost.** It works on Cloudflare only. Questions across rooms, such as how many there are, need a separate count, and lists of rooms and replays live in [another database](../accounts-and-replays.md).
