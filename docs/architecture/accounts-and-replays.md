# Accounts and replays

Layer: server

The small D1 database next to the rooms. It holds what does not belong to one room: replays, the list of rooms of people who signed in, and the daily totals.

**Files:** `server/accounts.ts`, `migrations/0001_start.sql`

**Talks to**
- The [room](room.md), which writes and deletes replays
- [Limits](limits.md), which keeps its daily totals here
- GitHub, for sign-in. Its token is dropped as soon as the name is known.

An account is optional. It only makes the list of rooms show up on another computer. A replay is a public page for whoever has its address, and it contains no room key.

The browser and the account keep the same list. When they differ, the owner's link always stays, and otherwise the link used last wins.

**When it fails**
- Sign-in is not set up: the button is hidden and rooms work without it.
- The database is down: open rooms go on, but new rooms, replays and sign-in stop.
