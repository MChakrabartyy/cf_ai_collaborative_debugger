# Record once, replay for everyone

Layer: decision

**Context.** When several people debug together, they need to look at the same moment. In a live debugger there is one current line, and whoever presses Step moves everybody.

**Choice.** The program runs once and becomes a [recording](../recording.md). Everybody moves through it at their own pace, forwards and backwards, and a note can point to a step.

**Rejected**
- A shared live session: only one person can explore at a time, and it ends when that browser closes.
- Running the program again for each person: random numbers and times would differ.

**Cost.** A run has to be small: 5,000 steps, 5 seconds, about 1 MB. Nobody can change a value halfway through. The [recorder](../recorder.md) must never change what the program does, which is the hardest part of the code.
