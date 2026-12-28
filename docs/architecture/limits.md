# Limits

Layer: server

Decides who may do how much. Reaching a limit pauses that one feature with a clear message.

**Files:** `server/limits.ts`, `server/limits-object.ts`, `server/network.ts`

| What | For one visitor | For everybody |
|---|---|---|
| Requests | 240 a minute | |
| New rooms | 20 a minute, 60 a day (5 when scarce) | 600 a day |
| Replays | 30 a day (3 when scarce) | 300 a day |
| Storage for rooms | 12 MB a day (1 MB when scarce) | 150 MB a day, 2.5 GB in all |
| Storage for replays | 5 MB a day (1.6 MB when scarce) | 20 MB a day, 400 MB in all |
| New accounts | | 200 a day |
| Changes to the room list of an account | 500 a day | 10,000 a day |

**Talks to**
- The [front door](front-door.md) and the [room](room.md), which ask it first
- [Accounts and replays](accounts-and-replays.md), where the daily totals are kept

**Scarce** means that half of what everybody gets in a day is gone. From then on one visitor gets less, so a few busy ones cannot take the rest.

**Storage** is counted before it is used. A [room](room.md) takes it in parts of 128 KB and gives it back when it is deleted. The rooms share 5 GB with other sites on the same account, and the cap keeps CollabCode from crowding them out.

Minutes are counted in 32 small Durable Objects. A visitor always lands on the same one, so the count is exact. A visitor is a network address, scrambled with the date. One IPv6 network counts as one visitor.

**When it fails:** people behind one shared address share its limits. If a counter cannot be reached, the request fails and is not let through.

See [Count requests ourselves](decisions/count-requests-ourselves.md).
