# Run code in the browser

Layer: decision

**Context.** A debugger has to run programs written by strangers. On a server that takes strong isolation and costs money for every run.

**Choice.** Code runs in the browser of whoever pressed Run, inside a sealed frame. See the [runner](../runner.md).

**Rejected**
- Containers on a server: they cost money, and an escape would reach other people's rooms.
- A hosted code runner: another service to pay for, and most do not give a value for every step.

**Cost.** Python has to be downloaded once by each browser. Programs cannot use packages, files or the network. A person with an edit key could send a made-up recording through the API, but that only misleads their own room.
