# How CollabCode looks

Read this before changing a page. The values live in `web/style.css`; this file says what they are for.

## The idea

A run is a strip of recorded steps, and the strip is yellow. Everything else follows from it.

- **Yellow means the recording.** It holds the steps in a room, the top of every page, the current line of code and the footer. Do not use it as decoration.
- **Red means the run went wrong here.** The step, its line and the value turn red together. Nothing else on the site is red except an error message and a delete button.
- **The logo is three steps,** the middle one gone wrong.
- **Show a real run.** The home page demo, the values under it and the assistant's answer all come from one recording (`web/demo.json`), and the room pictures are photographs of the app. Never draw a fake screen, and never invent people, reviews or numbers. Noor and Theo are example names and the page says so.

## Colours

| Name | Value | For | Contrast |
| --- | --- | --- | --- |
| `--ink` | #17161a | Text, buttons, the dark band | 18.0 on white, 12.6 on yellow |
| `--soft` | #5d5a64 | Second-rank text | 6.7 on white, 4.7 on yellow |
| `--line` | #d9d7dd | Hairlines | |
| `--tape` | #ffd43d | The recording | 12.6 on ink |
| `--tape-pale` | #fff3bf | One step | 16.1 under ink |
| `--wrong` | #b3261e | Where it went wrong | 6.5 with white |
| `--blue` | #1f4fd8 | Hover, focus, notes | 6.6 on white, 4.7 on yellow |

Red is never the only sign: the text beside it says what happened.

## Type

Familjen Grotesk for words, DM Mono for anything a program said: code, values, output. Both are served from the site itself.

| Where | Size |
| --- | --- |
| Home headline | 40 to 76 px |
| Page title | 38 to 60 px |
| Section heading | 34 px on the home page, 25 px elsewhere |
| Text | 17 px, line height 1.5 |
| Small text | 15 px. In the strip, 13 px |

## Layout

- Content is at most 1240 px wide, with 32 px at the sides and 18 px on phones.
- Pages change at 1000 px and 760 px. Nothing may scroll sideways at 360 px, and a test checks it.
- Corners are 6 px on controls, 8 px on the demo and pictures, 4 px on steps.
- Lists are rows with hairlines. No card grids and no shadows.
- The home page ends on the form that opens a room, because that is the job.

## Movement

Only things you touch move. `web/press.ts` marks the pressed control, and the style sheet does the rest: it gives a little in 80 ms, lights up from the point that was touched, and springs back in 480 ms. The keyboard gets the same answer. People who ask their device for less movement get the light without the movement.

Focus is a 3 px outline, blue on light and yellow on dark.

## Words

Plain and short. A heading says something about this run or this product, not about a category. Buttons say what happens next.
