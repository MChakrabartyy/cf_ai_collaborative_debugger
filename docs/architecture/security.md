# Security

Layer: across

## What is trusted

| Boundary | What crosses it | What guards it |
|---|---|---|
| People's code and the page | source in, recording out | The [runner](runner.md): a frame with an empty origin, no network and no storage |
| Browser and server | anything at all | The [front door](front-door.md): every body is checked for shape, and reading stops at the size limit, and every request is counted |
| Visitor and [room](room.md) | a key | 22 random letters, about 127 bits. Owner, edit and watch keys differ, and an owner can reset the other two. |
| Assistant and room | tool calls | The [MCP server](mcp-server.md) can do what the link allows, and never runs code or accepts a change |
| Another site and an account | a cookie | HttpOnly, SameSite=Lax, and changes only from our own origin |

Code, notes and output come from other people. The page shows them as text, and assistants are told to treat them as data.

## Why a visitor cannot spend the owner's money

- There is no paid service and no AI key of ours in the code, the settings or the database.
- [Ask Claude](ask-claude.md) uses the key that the visitor types in. The browser sends it to Anthropic and to nobody else, and a test checks that.
- Cloudflare's free plan stops at its allowance and does not bill.
- [Limits](limits.md) keep one visitor from using up that allowance for everybody.

## What is left

- An edit link is a password. Whoever has it can change the text until the owner resets it.
- A flood from many addresses can still use up the free allowance for the day. The site then pauses until midnight UTC.
- The sandbox was tested in Chromium. Safari and Firefox have not been tested.
