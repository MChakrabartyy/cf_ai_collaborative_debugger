# MCP server

Layer: server

Gives assistants the same rooms through eight tools: list and read practice bugs, open and read a room, read steps, find where a value changed, add a note and suggest a change.

**Files:** `server/mcp.ts`, `server/tools.ts`

**Talks to**
- The [front door](front-door.md), which hands it every `/mcp` request
- The [room](room.md), with the key from the link that a person shared
- The [checks](checks.md), to describe a [recording](recording.md)

It runs in a Durable Object for each visitor, because reading a long run takes more than the 10 ms a Worker gets.

**What it cannot do:** run code, or accept a change. People do both.

**When it fails:** the tool answers with a sentence that says what to do next, marked as an error.
