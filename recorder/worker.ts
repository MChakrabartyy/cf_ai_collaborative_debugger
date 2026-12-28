import { loadPyodide } from 'pyodide';
import type { Language, Recording } from '../shared/trace';
import { recordJavaScript } from './javascript';
import { pythonRecorder } from './python';

/**
 * Runs people's code. This worker lives inside a sandboxed frame with no
 * network, no cookies and no access to the page. See web/runner.ts.
 */

export interface PythonFiles {
  module: ArrayBuffer;
  wasm: ArrayBuffer;
  library: ArrayBuffer;
  lock: string;
}
export type ToRunner = { type: 'python'; files: PythonFiles } | { type: 'run'; language: Language; source: string };
export type FromRunner = { type: 'ready' } | { type: 'done'; recording: Recording } | { type: 'failed'; message: string };

let runPython: ((source: string) => Recording) | null = null;

async function startPython({ module, wasm, library, lock }: PythonFiles): Promise<void> {
  const base = 'https://files.invalid/';
  const files: Record<string, [ArrayBuffer, string]> = {
    [`${base}pyodide.asm.wasm`]: [wasm, 'application/wasm'],
    [`${base}python_stdlib.zip`]: [library, 'application/zip'],
  };
  const { fetch } = globalThis;
  // Python asks for its files by address. They are already here, so hand them over.
  globalThis.fetch = async (address) => {
    const file = files[String(address)];
    return file ? new Response(file[0], { headers: { 'Content-Type': file[1] } }) : new Response(null, { status: 404 });
  };
  const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
  try {
    const { default: createPyodideModule } = await import(/* @vite-ignore */ url);
    runPython = pythonRecorder(await loadPyodide({ indexURL: base, lockFileContents: lock, createPyodideModule }));
  } finally {
    URL.revokeObjectURL(url);
    globalThis.fetch = fetch;
  }
}

self.onmessage = ({ ports: [port] }: MessageEvent) => {
  if (!port) return;
  const send = (message: FromRunner) => port.postMessage(message);
  port.onmessage = async ({ data }: MessageEvent<ToRunner>) => {
    try {
      if (data.type === 'python') {
        await startPython(data.files);
        send({ type: 'ready' });
      } else if (data.language === 'javascript') {
        send({ type: 'done', recording: await recordJavaScript(data.source, undefined, self) });
      } else if (runPython) {
        send({ type: 'done', recording: runPython(data.source) });
      }
    } catch (error) {
      send({ type: 'failed', message: String(error) });
    }
  };
  send({ type: 'ready' });
};
