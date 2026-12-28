"""Records a Python program step by step. Runs inside Pyodide, in the browser."""

import ast
import builtins
import dis
import enum
import inspect
import gc
import json
import reprlib
import sys
import time
import types
from itertools import islice

FILE = "main.py"
PAUSES = inspect.CO_GENERATOR | inspect.CO_COROUTINE | inspect.CO_ASYNC_GENERATOR
YIELD = dis.opmap["YIELD_VALUE"]
RETURN = dis.opmap["RETURN_VALUE"]
# Here a StopIteration only says that a loop, `yield from` or `await` has reached its end.
ENDS = (dis.opmap["FOR_ITER"], dis.opmap["SEND"], dis.opmap["END_SEND"])

# Python's own way to read a class. `x.__class__`, `kind.__name__` and the rest can be replaced by the person's code.
NAME, MODULE, MRO, CLASS_DICT = (type.__dict__[name].__get__ for name in ("__name__", "__module__", "__mro__", "__dict__"))


def is_a(x, kinds):
    return issubclass(type(x), kinds)


def class_value(kind, name):
    return next((CLASS_DICT(k)[name] for k in MRO(kind) if name in CLASS_DICT(k)), None)


def own_dict(x):
    """The names an object holds, or nothing if its class put something else in the place of `__dict__`."""
    slot = class_value(type(x), "__dict__")
    return slot.__get__(x) if type(slot) in (types.GetSetDescriptorType, types.MemberDescriptorType) else {}


class Stopped(BaseException):
    """Raised to end a run. Not an Exception, so `except Exception` lets it through."""


class Shown(reprlib.Repr):
    def __init__(self):
        super().__init__()
        self.maxlevel = 4
        self.maxlist = self.maxtuple = self.maxset = self.maxfrozenset = 50
        self.maxdict = self.maxdeque = self.maxarray = 50
        self.maxstring = 1000
        self.maxlong = 100
        self.maxother = 200

    def repr1(self, x, level):
        """Never runs the person's own code, which could change what is being recorded."""
        kind = type(x)
        for base in (bool, int, float, complex, str, bytes):
            if is_a(x, base):
                if kind is not base and is_enum(x):
                    return self.enum(x)
                text = base.__repr__(x)
                return clip(text, self.maxstring)
        if is_a(x, dict):
            return self.named(kind, dict, self.pairs(dict.items(x), level))
        for base, left, right in ((list, "[", "]"), (tuple, "(", ")"), (set, "{", "}"), (frozenset, "{", "}")):
            if is_a(x, base):
                fields = class_value(kind, "_fields") if base is tuple else None
                if type(fields) is tuple:
                    names = zip(fields, tuple.__iter__(x))
                    return f"{NAME(kind)}({self.fields(names, level)})"
                items = base.__iter__(x)
                size = base.__len__(x)
                if level <= 0 and size:
                    return f"{left}...{right}"
                parts = [self.repr1(item, level - 1) for item in islice(items, self.maxlist)]
                if base in (set, frozenset):
                    parts.sort(key=lambda part: (len(part), part) if part[:1].isdigit() else (0, part))
                if size > self.maxlist:
                    parts.append("...")
                comma = "," if base is tuple and size == 1 else ""
                text = f"{left}{', '.join(parts)}{comma}{right}" if size or base in (list, tuple) else ""
                if base in (set, frozenset) and (not size or base is frozenset):
                    return f"{NAME(kind)}({text})"
                return self.named(kind, base, text)
        if is_enum(x):
            return self.enum(x)
        if MODULE(kind) == "__main__":
            if is_a(x, BaseException):
                args = BaseException.args.__get__(x)
                return f"{NAME(kind)}({', '.join(self.repr1(a, level - 1) for a in args)})"
            return f"{NAME(kind)}({self.fields(own_fields(x), level)})"
        if MODULE(kind) in ("collections", "types") and NAME(kind) in ("deque", "SimpleNamespace"):
            inner = self.repr1(list(x), level) if NAME(kind) == "deque" else self.fields(own_fields(x), level)
            return f"{NAME(kind)}({inner})"
        if not may_hold_own(x):
            return clip(repr(x), self.maxother)
        fields = list(own_fields(x))
        return clip(f"{NAME(kind)}({self.fields(fields, level)})" if fields else object.__repr__(x), self.maxother)

    def named(self, kind, base, text):
        return text if kind is base else f"{NAME(kind)}({text})"

    def enum(self, x):
        return f"{NAME(type(x))}.{own_dict(x)['_name_']}"

    def pairs(self, items, level):
        items = list(islice(items, self.maxdict + 1))
        if level <= 0 and items:
            return "{...}"
        parts = [f"{self.repr1(k, level - 1)}: {self.repr1(v, level - 1)}" for k, v in items[: self.maxdict]]
        return "{" + ", ".join(parts + ["..."] * (len(items) > self.maxdict)) + "}"

    def fields(self, items, level):
        items = list(items)
        if level <= 0 and items:
            return "..."
        return ", ".join(f"{name}={self.repr1(v, level - 1)}" for name, v in items[: self.maxdict])


def is_enum(x):
    return is_a(type(x), enum.EnumType) and "_name_" in own_dict(x)


# These print a name or an address, and never what they hold.
SEALED = (type, types.ModuleType, types.FunctionType, types.CodeType, types.FrameType, types.GeneratorType, types.CoroutineType)


def may_hold_own(x):
    """A library object that keeps the person's own objects, at any depth, would call their methods to print itself."""
    seen, queue = {id(x)}, [x]
    while queue:
        part = queue.pop()
        if MODULE(type(part)) == "__main__":
            return True
        if is_a(part, SEALED):
            continue
        for inner in gc.get_referents(part):
            if id(inner) not in seen:
                seen.add(id(inner))
                queue.append(inner)
        if len(seen) > 500:
            return True  # Too much to look through, so do not take the risk.
    return False


def own_fields(x):
    """What an object holds, read past any __getattr__ or property of the person's."""
    yield from own_dict(x).items()
    for kind in MRO(type(x)):
        for name, slot in CLASS_DICT(kind).items():
            if type(slot) is types.MemberDescriptorType and name != "__dict__":
                try:
                    yield name, slot.__get__(x)
                except AttributeError:
                    pass


SHOWN = Shown()


def clip(text, length):
    return text if len(text) <= length else text[: length - 1] + "…"


def cost(part):
    """How many bytes this takes up in the saved recording. For text, the quotes are left out."""
    return len(json.dumps(part, ensure_ascii=False, separators=(",", ":")).encode("utf-8", "backslashreplace")) - 2


def instruction(frame):
    """The instruction a frame has stopped at, and its argument."""
    code = frame.f_code.co_code
    return code[frame.f_lasti], code[frame.f_lasti + 1]


def kind_of(value):
    if value is None:
        return "nothing"
    if is_a(value, bool):
        return "boolean"
    if is_a(value, (int, float, complex)):
        return "number"
    if is_a(value, (str, bytes)):
        return "text"
    if is_a(value, (list, tuple, set, frozenset, range)):
        return "list"
    # An instance of the program's own class holds state worth seeing, even if it can be called.
    if callable(value) and (is_a(value, type) or MODULE(type(value)) != "__main__"):
        return "function"
    return "object"


def shown(value, length):
    try:
        text = SHOWN.repr(value)
    except Stopped:
        raise
    except BaseException:
        text = "(could not be read)"
    return {"kind": kind_of(value), "text": clip(text, length)}


def quiet_lines(source):
    """Lines that only define or import something, which are not worth a step."""
    quiet, busy = set(), set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            quiet.add(node.lineno)
            quiet.update(d.lineno for d in node.decorator_list)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            quiet.add(node.lineno)
        elif isinstance(node, ast.stmt):
            busy.add(node.lineno)
    return quiet - busy


class Printer:
    """Stands in for sys.stdout and keeps one entry per printed line."""

    def __init__(self, recorder):
        self.recorder = recorder
        self.lines = []
        self.rest = ""

    def write(self, text):
        self.recorder.check()
        text = str(text)
        self.recorder.grow(cost(text) + 3 * text.count("\n"))
        *lines, self.rest = (self.rest + text).split("\n")
        self.lines.extend(clip(line, 2000) for line in lines)
        return len(text)

    def flush(self):
        pass

    def close_line(self):
        if self.rest:
            self.lines.append(clip(self.rest, 2000))
            self.rest = ""
            return True
        return False


class Recorder:
    def __init__(self, max_steps, max_ms, max_bytes, max_text):
        self.max_steps = max_steps
        self.max_bytes = max_bytes * 0.8
        self.max_text = max_text
        self.deadline = time.monotonic() + max_ms / 1000
        self.steps = []
        self.calls = {}
        self.objects = 0
        self.quiet = set()
        self.size = 0
        self.stopped = None
        # Kept by id and dropped when the call ends. Holding the frame itself would
        # keep its variables alive, and the program would behave differently.
        self.frames = {}
        self.count = 0
        self.printer = Printer(self)

    def stop(self, reason):
        self.stopped = self.stopped or reason
        raise Stopped()

    def check(self):
        if self.stopped:
            raise Stopped()
        if time.monotonic() > self.deadline:
            self.stop("time")

    def grow(self, by):
        self.size += by
        if self.size > self.max_bytes:
            self.stop("size")

    def number(self, value, state, now):
        """Which list or object this is. An id can be used again, so only trust ids still in view."""
        key, near = id(value), state
        while key not in now and near is not None:
            if key in near["holds"]:
                now[key] = near["holds"][key]
            near = near["caller"]
        if key not in now:
            self.objects += 1
            now[key] = self.objects
        return now[key]

    def shown(self, value, state, now):
        seen = shown(value, self.max_text)
        # Values that cannot change are left out: sharing one never surprises anybody.
        if seen["kind"] in ("list", "object") and not is_a(value, (tuple, frozenset, range)):
            seen["ref"] = self.number(value, state, now)
        return seen

    def list_call(self, cause):
        while cause is not None and cause["id"] not in self.calls:
            above = cause["above"]
            self.calls[cause["id"]] = {
                "fn": cause["fn"],
                "caller": above["id"] if above else None,
                "line": cause["line"],
                **({} if cause["id"] == cause["frame"] else {"frame": cause["frame"]}),
            }
            self.grow(75 + cost(cause["fn"] or ""))
            cause = above

    def caused(self, state, above):
        """Notes who called or resumed this. An entry never changes, so later calls cannot rewrite earlier steps."""
        old, state["caller"] = state["cause"], above
        line, by = (above["line"], above["cause"]) if above else (None, None)
        if old is None or old["above"] is not by or old["line"] != line:
            state["cause"] = {"id": self.count, "frame": state["id"], "fn": state["fn"], "above": by, "line": line}
            state["depth"] = above["depth"] + 1 if above else 0
            self.count += 1

    def step(self, frame, state, result=None):
        self.check()
        if result is None and state["line"] in self.quiet and state["printed"] == len(self.printer.lines):
            return
        self.list_call(state["cause"])
        if len(self.steps) >= self.max_steps:
            self.stop("steps")
        at_top = state["depth"] == 0
        names = dict(frame.f_locals)
        if not at_top:
            for name in frame.f_code.co_names:
                if name in frame.f_globals:
                    names.setdefault(name, frame.f_globals[name])
        values = {}
        holds = {}
        for name, value in names.items():
            if name.startswith(("__", ".")) or is_a(value, types.ModuleType):
                continue
            seen = self.shown(value, state, holds)
            if seen["kind"] == "function":
                continue
            values[name] = seen
        state["holds"] = holds
        step = {
            "line": state["line"],
            "event": "line",
            "fn": state["fn"],
            "frame": state["id"],
            **({} if state["cause"]["id"] == state["id"] else {"call": state["cause"]["id"]}),
            "depth": state["depth"],
            "values": values,
            "printed": len(self.printer.lines),
        }
        if result is not None:
            step["event"] = "return"
            step["result"] = self.shown(result[0], state, holds)
        self.grow(cost(step) + 3)
        self.steps.append(step)

    def trace(self, frame, event, arg):
        if frame.f_code.co_filename != FILE:
            return None
        self.check()
        pauses = frame.f_code.co_flags & PAUSES
        state = self.frames.get(id(frame))
        # A paused call can be thrown away without an event, and its id used again.
        # A resumed one starts at a RESUME with an argument, a new one at RESUME 0.
        above = None
        if state is None or event == "call":
            caller = frame.f_back
            while caller is not None and id(caller) not in self.frames:
                caller = caller.f_back
            above = self.frames[id(caller)] if caller else None
        if state is None or (event == "call" and not (pauses and instruction(frame)[1] & 3)):
            state = {
                "id": self.count,
                "line": None,
                "raised": False,
                "fn": clip(frame.f_code.co_name.strip("<>"), 200) if above else None,
                "cause": None,
                "printed": 0,
                "holds": {},
            }
            self.caused(state, above)
            self.frames[id(frame)] = state
        elif event == "call":
            self.caused(state, above)
            # Resumed in the middle of a line, which gets no event of its own.
            state["line"] = frame.f_lineno
            state["printed"] = len(self.printer.lines)
            state["raised"] = False

        if event == "line":
            # The event comes before a line runs, so this one completes the last.
            if state["line"] is not None and not state["raised"]:
                self.step(frame, state)
            state["line"] = frame.f_lineno
            state["printed"] = len(self.printer.lines)
            state["raised"] = False
        elif event == "exception":
            state["raised"] = not (issubclass(arg[0], StopIteration) and instruction(frame)[0] in ENDS)
        elif event == "return":
            # An error that was caught on this line does not take away what the line returns.
            if state["line"] is not None and (not state["raised"] or instruction(frame)[0] == RETURN):
                if frame.f_code.co_flags & inspect.CO_ASYNC_GENERATOR and instruction(frame) == (YIELD, 0):
                    # Python hands over an internal wrapper here, which holds only the value. An await has a 1.
                    arg = next(iter(gc.get_referents(arg)), None)
                is_call = state["depth"] > 0 and frame.f_code.co_name != "<module>"
                self.step(frame, state, (arg,) if is_call else None)
            state["line"] = None
            if not (pauses and instruction(frame)[0] == YIELD):
                del self.frames[id(frame)]
        return self.trace


def error_line(error):
    line = None
    tb = error.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == FILE:
            line = tb.tb_lineno
        tb = tb.tb_next
    return line


def described(error):
    kind = type.__dict__["__name__"].__get__(type(error))
    try:
        text = f"{error}"
    except BaseException:
        text = "<exception str() failed>"  # The program's own __str__ is broken. Python prints the same.
    message = clip(f"{kind}: {text}".rstrip(": "), 500)
    if is_a(error, ModuleNotFoundError):
        message += ". Rooms have Python's standard library, but no other packages."
    return message


def no_input(prompt=""):
    raise RuntimeError("input() is not available in a room. Put the value in the code instead.")


def record(source, max_steps, max_ms, max_bytes, max_text):
    recorder = Recorder(max_steps, max_ms, max_bytes, max_text)
    ending = {"kind": "finished"}
    try:
        code = compile(source, FILE, "exec")
        recorder.quiet = quiet_lines(source)
    except (SyntaxError, ValueError) as error:
        message = f"{type(error).__name__}: {getattr(error, 'msg', None) or error}"
        ending = {"kind": "error", "message": message, "line": getattr(error, "lineno", None)}
        return json.dumps({"steps": [], "output": [], "ending": ending})

    out, err, ask = sys.stdout, sys.stderr, builtins.input
    sys.stdout = sys.stderr = recorder.printer
    builtins.input = no_input
    # A real module, because pickle, dataclasses and others look a program's own names up in it.
    main, before = types.ModuleType("__main__"), sys.modules.get("__main__")
    main.__builtins__ = builtins
    sys.modules["__main__"] = main
    try:
        sys.settrace(recorder.trace)
        try:
            exec(code, main.__dict__)
        finally:
            sys.settrace(None)
    except Stopped:
        pass
    except SystemExit:
        pass
    except BaseException as error:
        ending = {"kind": "error", "message": described(error), "line": error_line(error)}
    finally:
        sys.stdout, sys.stderr, builtins.input = out, err, ask
        if before is None:
            sys.modules.pop("__main__", None)
        else:
            sys.modules["__main__"] = before

    if recorder.printer.close_line() and recorder.steps:
        # The last line had no line break, so the last step has not counted it yet.
        recorder.steps[-1]["printed"] = len(recorder.printer.lines)
    if recorder.stopped:
        ending = {"kind": "stopped", "reason": recorder.stopped}
    return json.dumps({"steps": recorder.steps, "calls": recorder.calls, "output": recorder.printer.lines, "ending": ending})
