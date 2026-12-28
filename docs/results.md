# Measured results

Measured on 2026-12-27 with `npm run measure` and `npm test`. Server, database and people all ran on one 4-core machine, so nothing here includes internet delay.

| Question | Result | How it was measured |
|---|---|---|
| Does typing get lost? | 0 of 1,200 insertions, over 113 dropped connections | Three clients insert at random places for 100 rounds, and drop out at random. After each round all copies and the server's copy must match. |
| How fast do ten people see a keystroke? | 1.8 ms median, 2.4 ms for 95 of 100, 5.9 ms at worst | 500 keystrokes, each timed until the slowest of the other nine has it. |
| Does recording change what a program does? | Same output for all 14 JavaScript programs | Each practice program and its fix runs with and without the recorder. |
| Do the checks find bugs? | They name the right step in 11 of 13 practice bugs, with no false alarm on the 13 fixes | We wrote both the bugs and the checks, so expect less on other code. They miss `coldest-night` and `leap-year`. |
| Does the MCP server work? | All 8 tools, called by a real MCP client | `tests/rooms.test.ts` |
| Can code get out of its sandbox? | Network, sockets, scripts, storage and the page were all refused in Chromium | `tests/browser.test.ts` |

## Not measured yet

- Delay over the internet, which needs the site to be online
- Safari and Firefox
- An answer from the real Claude API. The tests use a stand-in, so that they need no key
- Signing in through the real GitHub. The tests use a stand-in there too
