# How CollabCode looks

Read this before changing a page. The values live in `web/style.css` (base), `web/ide.css` (the editor) and `web/home.css` (page frame and home page). This file says what they are for.

## The idea

The product is a code editor that plays back a recorded run, so the whole site looks like that editor: near-black, quiet, with one mint accent. The layout follows a dark product landing page that the owner picked as the reference. The code is our own.

- **Mint means where you are.** The open step, its line, the active tab, the Run button. One card on the home page is solid mint. Do not spend it on anything else.
- **Red means the run went wrong here.** The step, its line and the value turn red together. Otherwise red is only for errors and deleting.
- **There is one editor.** `web/ide.tsx` draws the room, the replay and the example on the home page. What a visitor sees on the home page is what they get.
- **Show a real run.** The example plays two recordings (`web/demo.json`), before and after its fix. Never draw a fake screen, and never invent people, reviews or numbers. Noor and Theo are example names.

## The editor

| Part | Holds |
| --- | --- |
| Title bar | Room name, who is here, Share, Run |
| Rail | Opens the side panel: Variables, Runs, People. Also shows and hides the notes |
| Side panel | Variables, every value one of them had, the call stack |
| Tabs | The shared code, and the code as an older run had it |
| Step bar | First, back, forward, last |
| Bottom panel | Steps, Output |
| Notes | Suggested changes, notes, built-in checks |
| Status bar | Connection, saving, line, language |

It measures its own width, not the window's. Under 1080 px the notes become a tab. Under 720 px the side panel does too, and the step bar moves to the bottom, within reach of a thumb.

## Colours

| Name | Value | For |
| --- | --- | --- |
| `--bg` | #101312 | Pages |
| `--panel` | #151918 | Dialogs, inputs |
| `--ink` | #e7eceb | Text, main buttons |
| `--soft` | #9ca8a4 | Second-rank text |
| `--mint` | #50fdd8 | Where you are, focus |
| `--wrong` | #ff8a7d | Where it went wrong, as text |
| `--wrong-fill` | #8c2a20 | Where it went wrong, as a step |

Colour is never the only sign: the text beside it says what happened. The eight name colours in `web/room/useRoom.ts` all pass 4.5 to 1 under white initials.

## Type

Inter for words, JetBrains Mono for anything a program said: code, values, output. Ligatures are off in code, because `<=` has to look like what was typed. Both fonts are served from the site itself.

Headlines are 62 px on the home page and 52 px elsewhere, 32 to 40 px on phones. Text is 16 to 18 px. The editor uses 12 to 15 px, and 16 px in phone inputs so that the page does not zoom.

## Layout

- Pages are at most 1220 px wide and change at 1260, 1100, 960 and 760 px. Nothing may scroll sideways at 360 px, and a test checks it.
- Every page starts with a rounded panel that has a mint glow and a faint grid. The menu sits inside it.

## Movement

Sections of the home page fade and slide in once. Pressed controls give a little and light up where they were touched (`web/press.ts`). People who ask their device for less movement get neither the slide nor the give.

## Words

Plain and short. A heading says something about this run or this product, not about a category. Buttons say what happens next.
