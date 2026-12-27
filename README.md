# CollabCode

A debugger you can send as a link. Run a small JavaScript or Python program once, and everyone in the room steps through the same recording, sees what each variable held, and pins notes to the step where it went wrong.

![A room at step 6 of a run, where sum turns from the number 12 into the text "1228"](docs/room.png)

## What it does

- Records every line of a run, up to 5,000 steps or 5 seconds, with the value of every variable
- Merges typing from everyone in the room, also after a lost connection
- Points at eleven common mistakes without AI, such as a number turning into text
- Compares a run with the one before and jumps to the first step that differs
- Shares a finished run as a page that does not give access to the room
- Offers the same rooms through an HTTP API and an MCP server with eight tools
- Answers questions with Claude, on the visitor's own Anthropic key

## What it does not do

It runs one file, without packages, files, network or a web page. Assistants cannot run code or change it: a suggested edit waits until a person accepts it. A room is deleted after 90 days without a visit. The site lists all limits at `/limits`.

## How it works

| Part | Where | Why |
|---|---|---|
| Recorder | `recorder/` | JavaScript is rewritten with [acorn](https://github.com/acornjs/acorn) so each statement reports its values. Python runs in [Pyodide](https://pyodide.org) with a trace function. |
| Sandbox | `web/runner.ts`, `web/public/runner/` | Code runs in the browser of whoever pressed Run, inside a frame with its own empty origin and no network. It never runs on a server. |
| Rooms | `server/room.ts` | One Cloudflare Durable Object per room, with its own SQLite. Typing is merged with [Yjs](https://yjs.dev). |
| Checks | `shared/checks.ts` | Eleven rules that read recorded steps. |
| MCP server | `server/mcp.ts` | Runs in a Durable Object, because the free plan gives an ordinary Worker 10 ms of work. |
| Accounts and replays | `server/accounts.ts`, `migrations/` | Cloudflare D1. Accounts are optional and use GitHub. |
| Website | `web/` | React and CodeMirror, built with Vite and served as static files. |

A room link looks like `/r/ID#k=KEY`. The key sits after the `#`, so browsers do not send it when they load the page. Each room has an owner key, an edit key and a watch key.

## What keeps it free

There is no paid service and no AI key of ours anywhere. Requests are limited per visitor, new rooms, accounts and replays have a daily total, and every room has size limits. The numbers are in `server/limits.ts` and at the top of `server/room.ts`. Reaching a limit pauses that feature. It does not cost anything.

## Run it

You need Node 22 or newer.

```sh
npm install
npm run dev
```

This builds the site, makes a local database and starts everything on your machine. No account is needed.

```sh
npm run bundle && npm test   # all tests, including a real browser
npm run measure              # the numbers in docs/results.md
```

The browser tests need Chromium. Run `npx playwright install chromium` once, or set `CHROMIUM_PATH` to one you have.

## Put it online

1. `npx wrangler d1 create collabcode`, then put the id it prints in `wrangler.jsonc`
2. `npm run db:remote`
3. `npm run deploy`

GitHub sign-in is off until you set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` with `npx wrangler secret put`. Rooms work without it.

## License

MIT
