# Ask Claude

Layer: browser

Answers a question about one step, using only the recorded steps near it. It can suggest one small edit.

**Files:** `web/assistant.ts`, `web/room/AskClaude.tsx`, `web/sample.ts`

**Talks to**
- Anthropic's API, straight from the browser, with the key the visitor typed in
- The [checks](checks.md), for findings to send along
- The [room](room.md), where an answer becomes a note and an edit waits for a person to accept it

**When it fails**
- No key: it shows a sample answer, marked as a sample.
- An answer that points to a missing step, or an edit that does not match the source: that part is left out.

The key stays in the memory of the page. It is never stored and never sent to our server. See [Visitors bring their own AI key](decisions/own-ai-key.md).
