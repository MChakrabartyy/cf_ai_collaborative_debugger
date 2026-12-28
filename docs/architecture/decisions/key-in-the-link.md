# The key is in the link

Layer: decision

**Context.** Someone who is stuck wants help now. Asking the helper to make an account first loses them.

**Choice.** A [room](../room.md) link is `/r/ID#k=KEY`. Whoever has it is in. The key comes after the `#`, which browsers do not send when they load a page, so it stays out of server logs. The page then sends it as a header.

**Rejected**
- Accounts for everybody: safer to take back, but much slower to start.
- The key in the path or the query: it would end up in logs and in the address that other sites are told about.

**Cost.** A link can be passed on. The owner can reset the edit and watch links, which drops everybody who used the old one. [Security](../security.md) lists what is left.
