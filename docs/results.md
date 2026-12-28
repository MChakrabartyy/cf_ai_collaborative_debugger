# Measured results

Measured on 2026-12-27 with `npm run measure` and `npm test`. Server, database and people all ran on one 4-core machine, so this table does not include internet delay. The live site is measured further down.

| Question | Result | How it was measured |
|---|---|---|
| Does typing get lost? | 0 of 1,200 insertions, over 113 dropped connections | Three clients insert at random places for 100 rounds, and drop out at random. After each round all copies and the server's copy must match. |
| How fast do ten people see a keystroke? | 1.8 ms median, 2.4 ms for 95 of 100, 5.9 ms at worst | 500 keystrokes, each timed until the slowest of the other nine has it. |
| Does recording change what a program does? | Same output for all 14 JavaScript programs | Each practice program and its fix runs with and without the recorder. |
| Do the checks find bugs? | They name the right step in 11 of 13 practice bugs, with no false alarm on the 13 fixes | We wrote both the bugs and the checks, so expect less on other code. They miss `coldest-night` and `leap-year`. |
| Does the MCP server work? | All 8 tools, called by a real MCP client | `tests/rooms.test.ts` |
| Can code get out of its sandbox? | Network, sockets, scripts, storage and the page were all refused in Chromium | `tests/browser.test.ts` |

## On the live site

Measured on 2026-12-28 against the public site on Cloudflare's free plan, from one cloud machine in the eastern United States.

| Question | Result | How it was measured |
|---|---|---|
| How fast does another person see a keystroke? | 85 ms median, 93 ms for 95 of 100, 155 ms at worst | 100 keystrokes between two connections from the same machine. People further away will see more delay. |
| Does the site work for visitors? | 19 of 20 browser tests passed. The other found the docs page too wide for a phone, which is now fixed | `tests/browser.test.ts` in Chromium, pointed at the live site |
| Do the limits hold? | 240 of 270 requests answered, the other 30 refused | One connection asking as fast as it could, with a limit of 240 a minute |
| Does the MCP server work? | All 8 tools, and a watch link could not add a note | A real MCP client |

## Not measured yet

- Safari and Firefox
- An answer from the real Claude API. The tests use a stand-in, so that they need no key
- Signing in through the real GitHub. The tests use a stand-in there too
