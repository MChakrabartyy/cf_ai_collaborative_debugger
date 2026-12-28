# Architecture

CollabCode records one run of a small program in the browser and lets a room of people step through it. These notes describe each part, how it fails, and why it is built that way.

Open this folder as a vault in [Obsidian](https://obsidian.md) and its graph view shows the same structure as this map. The map is drawn from the links between the notes by `scripts/map.mjs`, and a test fails if the two differ. This index is left out of it, because it links to everything.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="map-dark.svg">
  <img alt="Graph of the notes in this folder. Room, Recording and Front door have the most links." src="map-light.svg">
</picture>

## In the browser

- [Website](website.md): the pages, the editor and the player
- [Runner](runner.md): the sealed frame where people's code runs
- [Recorder](recorder.md): turns a program into steps
- [Ask Claude](ask-claude.md): questions on the visitor's own key

## Shared

- [Recording](recording.md): the format of a run, used everywhere
- [Checks](checks.md): eleven rules that spot common mistakes

## On the server

- [Front door](front-door.md): the Worker that every request passes
- [Room](room.md): one Durable Object per room
- [MCP server](mcp-server.md): the same rooms for assistants
- [Limits](limits.md): who may do how much
- [Accounts and replays](accounts-and-replays.md): the small database next to the rooms

## Across the parts

- [Flows](flows.md): the three requests that matter most
- [Security](security.md): what is trusted, and why a visitor cannot spend the owner's money

## Decisions

- [Run code in the browser](decisions/run-code-in-the-browser.md)
- [Record once, replay for everyone](decisions/record-once.md)
- [One Durable Object per room](decisions/one-object-per-room.md)
- [The key is in the link](decisions/key-in-the-link.md)
- [Count requests ourselves](decisions/count-requests-ourselves.md)
- [Visitors bring their own AI key](decisions/own-ai-key.md)
