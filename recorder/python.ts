import type { PyodideInterface } from 'pyodide';
import {
  MAX_RUN_BYTES,
  MAX_RUN_MS,
  MAX_STEPS,
  MAX_VALUE_LENGTH,
  type Recording,
} from '../shared/trace';
import tracer from './tracer.py?raw';

/** Loads the tracer into a Python that is already running and returns a runner. */
export function pythonRecorder(python: PyodideInterface, limitMs = MAX_RUN_MS) {
  const scope = python.globals.get('dict')();
  python.runPython(tracer, { globals: scope });
  const record = scope.get('record');
  return (source: string): Recording => ({
    language: 'python',
    source,
    ...JSON.parse(record(source, MAX_STEPS, limitMs, MAX_RUN_BYTES, MAX_VALUE_LENGTH)),
  });
}
