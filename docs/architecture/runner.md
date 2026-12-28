# Runner

Layer: browser

Runs people's code where it can do no harm. The page opens a hidden frame that has an empty origin, no network and no storage. The code runs in a worker inside that frame. Closing the frame ends whatever is running.

**Files:** `web/runner.ts`, `web/public/runner/frame.html`, `web/public/_headers`, `recorder/worker.ts`

**Talks to**
- The [recorder](recorder.md), which runs inside the worker
- The [website](website.md), over a private message channel. It gets back one finished [recording](recording.md).

**When it fails**
- A calculation that never lets go: the page waits two seconds past the limit, then removes the frame and reports a run stopped for time.
- Python's files do not download: the run says so, and the next try starts the download again.

Every run gets a new frame, so nothing an earlier program changed can reach the next. Python takes a moment to start, so the next interpreter starts while people look at the current run. The reasons are in [Run code in the browser](decisions/run-code-in-the-browser.md).
