# Checks

Layer: shared

Eleven rules that read a [recording](recording.md) and name the step where something common went wrong, such as a number turning into text or a list changing while a loop reads it. No AI is involved, so the same run always gives the same answer.

**Files:** `shared/checks.ts`, `shared/practice.ts`

**Used by**
- The [website](website.md), next to the player
- The [MCP server](mcp-server.md), when an assistant reads a room
- [Ask Claude](ask-claude.md), which sends the findings along with the question

**When it fails:** a rule can miss a bug. The rules name the right step in 11 of the 13 practice bugs and stay silent on the 13 fixes. The same person wrote the bugs and the rules, so expect less on other code. See `docs/results.md`.
