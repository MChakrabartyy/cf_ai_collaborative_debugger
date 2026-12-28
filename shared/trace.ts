/**
 * The recorded run. Runners produce it in the browser, rooms store it, and the
 * step tape, the built-in checks and the assistant all read it.
 */

export type Language = 'javascript' | 'python';

export type ValueKind =
  | 'number'
  | 'text'
  | 'boolean'
  | 'nothing'
  | 'list'
  | 'object'
  | 'function'
  | 'other';

export interface RecordedValue {
  kind: ValueKind;
  /** Short printable form, already cut to MAX_VALUE_LENGTH. Text is quoted. */
  text: string;
  /** Lists and objects only. Two names with the same number hold the very same thing. */
  ref?: number;
}

/** What happened at a step. Loops and tests are separate from ordinary lines. */
export type StepEvent = 'line' | 'loop' | 'test' | 'return';

export interface Step {
  /** 1-based line in the source that was run. */
  line: number;
  event: StepEvent;
  /** Name of the running function, or null at the top level. */
  fn: string | null;
  /** Which call this step belongs to. The top level is 0. Recursion gets new numbers. */
  frame: number;
  /** Which entry in `calls` led here, if not `frame`. A generator can be asked for its next value from another place. */
  call?: number;
  /** How many calls deep the step is. The top level is 0. */
  depth: number;
  /** Names in use at this step, after the line ran. Functions are left out. */
  values: Record<string, RecordedValue>;
  /** What a test or a return came to. */
  result?: RecordedValue;
  /** How many printed entries existed after this step. */
  printed: number;
}

/** Who called a function, and from which line. */
export interface Call {
  fn: string | null;
  caller: number | null;
  line: number | null;
  /** The `frame` this belongs to, if it has another number. */
  frame?: number;
}

export type Ending =
  | { kind: 'finished' }
  | { kind: 'error'; message: string; line: number | null }
  | { kind: 'stopped'; reason: 'time' | 'steps' | 'size' };

/** What a recorder returns. The room adds who ran it and when. */
export interface Recording {
  language: Language;
  source: string;
  steps: Step[];
  /** The calls that have steps, and their callers, by `frame` number (or a step's `call`). */
  calls?: Record<number, Call>;
  output: string[];
  ending: Ending;
}

export interface Run extends Recording {
  id: string;
  number: number;
  ranBy: string;
  startedAt: number;
}

export const MAX_STEPS = 5_000;
export const MAX_RUN_MS = 5_000;
export const MAX_VALUE_LENGTH = 200;
export const MAX_RUN_BYTES = 1_000_000;
export const MAX_SOURCE_LENGTH = 50_000;
