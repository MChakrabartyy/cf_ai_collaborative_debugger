import type { Ending, Language, Run } from './trace';

/** What a link lets its holder do. Only the owner can reset links or delete. */
export type Role = 'owner' | 'edit' | 'watch';

export interface Note {
  id: string;
  runId: string | null;
  /** Index into the run's steps, or null for a note on the whole room. */
  step: number | null;
  author: string;
  kind: 'person' | 'assistant' | 'tool';
  text: string;
  createdAt: number;
}

/** A suggested edit. Nothing changes until a person accepts it. */
export interface Change {
  id: string;
  author: string;
  why: string;
  find: string;
  replace: string;
  status: 'open' | 'accepted' | 'declined' | 'outdated';
  decidedBy: string | null;
  createdAt: number;
}

export type RunSummary = Pick<Run, 'id' | 'number' | 'ranBy' | 'startedAt' | 'ending'> & {
  stepCount: number;
  lastOutput: string | null;
};

export interface RoomView {
  id: string;
  title: string;
  language: Language;
  practice: string | null;
  source: string;
  role: Role;
  createdAt: number;
  runs: RunSummary[];
  notes: Note[];
  changes: Change[];
}

export interface RoomLinks {
  edit: string;
  watch: string;
}

export interface CreatedRoom {
  id: string;
  /** Keep this one. It can reset the other links and delete the room. */
  ownerKey: string;
  editKey: string;
  watchKey: string;
}

export interface Replay {
  id: string;
  title: string;
  run: Run;
  notes: Note[];
  createdAt: number;
}

/** Text messages on the live connection. Typing and cursors go as binary. */
export type LiveEvent =
  | { type: 'room'; title: string; language: Language }
  | { type: 'run'; run: RunSummary }
  | { type: 'note'; note: Note }
  | { type: 'note-removed'; id: string }
  | { type: 'change'; change: Change }
  | { type: 'who' }
  | { type: 'left'; client: number }
  | { type: 'saved' }
  | { type: 'gone'; reason: 'deleted' | 'link-reset' };

export function endingText(ending: Ending): string {
  if (ending.kind === 'finished') return 'Finished';
  if (ending.kind === 'error') return ending.line ? `Stopped on line ${ending.line}: ${ending.message}` : ending.message;
  return {
    time: 'Stopped after 5 seconds',
    steps: 'Stopped after 5,000 steps',
    size: 'Stopped because the recording got too big',
  }[ending.reason];
}
