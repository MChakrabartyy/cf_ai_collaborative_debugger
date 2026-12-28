# Visitors bring their own AI key

Layer: decision

**Context.** An assistant that anybody can use for free is an open bill for whoever runs the site.

**Choice.** [Ask Claude](../ask-claude.md) works only with a key that the visitor types in, and the browser calls Anthropic directly. Without a key there is a sample answer, marked as one. The [checks](../checks.md) help everybody, without AI.

**Rejected**
- Our own key with a limit: a limit can have a bug, and then it costs real money.
- A free hosted model: the first plan. Its allowance is shared, so one visitor could use it up.
- Sending the visitor's key through our server: then we would be holding other people's keys.

**Cost.** Most visitors have no key and only see the sample. An assistant they already use can join through the [MCP server](../mcp-server.md) without giving us anything.
