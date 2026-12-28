# Front door

Layer: server

The Worker that takes every request to `/api` and `/mcp`. It does almost no work itself, because the free plan gives a Worker 10 ms of computing for each request. It counts the request, then passes it on.

**Files:** `server/index.ts`, `server/http.ts`, `server/rooms.ts`, `wrangler.jsonc`

**Talks to**
- [Limits](limits.md), before anything else
- The [room](room.md) named in the address
- The [MCP server](mcp-server.md), for `/mcp`
- [Accounts and replays](accounts-and-replays.md)

**When it fails**
- A body that is too large is refused while it is being read, so it never fills the memory.
- A wrong key and a room that does not exist give the same answer, so nobody can search for rooms.
- An unexpected error is logged, and the visitor gets a plain message without details.
- `/api/health` checks the database and a room. The status page shows the result.
