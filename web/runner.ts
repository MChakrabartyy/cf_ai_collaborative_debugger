import type { FromRunner, PythonFiles, ToRunner } from '../recorder/worker';
import { MAX_RUN_MS, type Language, type Recording } from '../shared/trace';

/**
 * Runs code in a sandboxed frame. The frame has its own empty origin, so code
 * in it cannot read this page, its cookies or its storage, and cannot use the
 * network. Removing the frame ends whatever is running.
 */
interface Box {
  ask(message: ToRunner, waitMs: number): Promise<FromRunner | null>;
  close(): void;
}

let code: Promise<string> | null = null;
let python: Promise<Box> | null = null;
let pythonFiles: Promise<PythonFiles> | null = null;

const get = async (path: string): Promise<Response> => {
  const response = await fetch(path);
  if (!response.ok) throw new Error('The runner could not be loaded. Check your connection and try again.');
  return response;
};

async function openBox(): Promise<Box> {
  code ??= get('/runner/worker.js').then((r) => r.text());
  const source = await code.catch((error) => {
    code = null;
    throw error;
  });
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = 'Code runner';
  frame.hidden = true;
  frame.src = '/runner/frame';
  await new Promise<void>((done) => {
    frame.onload = () => done();
    document.body.append(frame);
  });
  const { port1, port2 } = new MessageChannel();
  // The frame's origin is empty by design, so there is no name to put here.
  frame.contentWindow!.postMessage({ code: source }, '*', [port2]);
  const box: Box = {
    ask: (message, waitMs) =>
      new Promise((done) => {
        const timer = setTimeout(() => done(null), waitMs);
        port1.onmessage = ({ data }: MessageEvent<FromRunner>) => {
          clearTimeout(timer);
          done(data);
        };
        port1.postMessage(message);
      }),
    close: () => {
      port1.close();
      frame.remove();
    },
  };
  const up = await new Promise<boolean>((done) => {
    const timer = setTimeout(() => done(false), 10_000);
    port1.onmessage = () => {
      clearTimeout(timer);
      done(true);
    };
  });
  if (!up) {
    box.close();
    throw new Error('The runner did not start in this browser. Reload the page and try again.');
  }
  return box;
}

function getPython(): Promise<PythonFiles> {
  pythonFiles ??= Promise.all([
    get(`${PYTHON_FILES}/pyodide.asm.mjs`).then((r) => r.arrayBuffer()),
    get(`${PYTHON_FILES}/pyodide.asm.wasm`).then((r) => r.arrayBuffer()),
    get(`${PYTHON_FILES}/python_stdlib.zip`).then((r) => r.arrayBuffer()),
    get(`${PYTHON_FILES}/pyodide-lock.json`).then((r) => r.text()),
  ]).then(([module, wasm, library, lock]) => ({ module, wasm, library, lock }));
  pythonFiles.catch(() => (pythonFiles = null));
  return pythonFiles;
}

/** Starts a Python for the next run. The download happens once. */
export function preparePython(): Promise<Box> {
  python ??= (async () => {
    const files = await getPython();
    const box = await openBox();
    const reply = await box.ask({ type: 'python', files }, 60_000);
    if (reply?.type !== 'ready') {
      box.close();
      throw new Error('Python did not start. Reload the page and try again.');
    }
    return box;
  })();
  python.catch(() => (python = null));
  return python;
}

export async function runCode(language: Language, source: string): Promise<Recording> {
  const box = language === 'python' ? await preparePython() : await openBox();
  // Every run gets a clean box, so nothing an earlier program changed can reach it.
  if (language === 'python') python = null;
  const reply = await box.ask({ type: 'run', language, source }, MAX_RUN_MS + 2000);
  box.close();
  // Python takes a moment to start, so the next one starts while people look at this run.
  if (language === 'python') void preparePython().catch(() => {});
  if (reply?.type === 'done') return reply.recording;
  if (reply?.type === 'failed') throw new Error('The runner stopped unexpectedly. Run it again.');
  // One long calculation can block the recorder itself. The frame is gone now.
  return { language, source, steps: [], output: [], ending: { kind: 'stopped', reason: 'time' } };
}
