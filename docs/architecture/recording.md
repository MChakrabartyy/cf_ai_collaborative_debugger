# Recording

Layer: shared

The one format that every other part agrees on: the source, the steps, the calls, the printed output and how the run ended. A list or object carries a number, so two names for the same list can be told from two equal lists.

**Files:** `shared/trace.ts`, `shared/api.ts`, `shared/explain.ts`

`shared/explain.ts` answers questions about a recording: the history of a variable, the calls that led to a step, other names for the same list, and the first step where two runs differ.

**Limits:** 5,000 steps, 5 seconds and about 1 MB for each run. They are at the top of `shared/trace.ts`. The [recorder](recorder.md) stops at them, and the [room](room.md) checks the shape and size again, because the API takes recordings from anybody with an edit key.

Why a run is a file and not a live session is in [Record once, replay for everyone](decisions/record-once.md).
