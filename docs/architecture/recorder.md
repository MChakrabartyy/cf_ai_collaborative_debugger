# Recorder

Layer: browser

Turns a program into a list of steps, each with the line, the call it belongs to and the value of every variable.

| Language | How | Files |
|---|---|---|
| JavaScript | [acorn](https://github.com/acornjs/acorn) parses the source and each statement is rewritten to report its values | `recorder/instrument.ts`, `recorder/javascript.ts` |
| TypeScript | [Sucrase](https://github.com/alangpierce/sucrase) takes the types out first, then as JavaScript | `recorder/instrument.ts` |
| Python | a trace function inside [Pyodide](https://pyodide.org) | `recorder/tracer.py`, `recorder/python.ts` |

**Talks to**
- The [runner](runner.md), which starts it
- The [recording](recording.md) format, which it fills in

**The rule it must keep:** recording may not change what the program does. Values are read without calling the program's own methods or getters (`recorder/inspect.ts`), finished Python calls are let go so that finalizers still run, and rewriting an async function adds no extra wait.

**The names it adds** start with a prefix that no name in the program starts with, so they cannot clash.

**Pauses:** at an `await`, a `yield` or a `for await` the recorder notes that this call gave control away. That is how the call stack stays right when several calls are under way. A generator belongs to whoever asked for its latest value, so its caller can change between two steps.

**When it fails**
- Too long, too many steps or too large: the run stops and keeps the steps it has.
- The program throws: the steps up to the error are kept, with the line where it started.
