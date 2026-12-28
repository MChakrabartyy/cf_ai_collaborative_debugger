# Count requests ourselves

Layer: decision

**Context.** The first version used Cloudflare's built-in rate limiter. On another project of the same owner it let 100 of 100 quick requests through a limit of 30 a minute. It passes every local test, so nothing shows the problem before the site is live.

**Choice.** The [limits](../limits.md) are counted in Durable Objects. One visitor always reaches the same counter, so there is one count.

**Rejected**
- The built-in limiter: it did not hold.
- Counting in the shared database: a write for each request would use up the free allowance.

**Cost.** Each request waits for one more call. A server remembers for the rest of the minute who is over the limit, so a flood does not keep the counter busy.
