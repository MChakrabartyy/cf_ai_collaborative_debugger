import * as decoding from 'lib0/decoding';
import { z } from 'zod';
import { MAX_STEPS } from '../shared/trace';

const MAX_PRESENCE_BYTES = 2_000;

const cursor = z.object({ anchor: z.unknown(), head: z.unknown() });
/** What one person tells the others: who they are, and what they are looking at. */
const presence = z.strictObject({
  user: z.strictObject({
    name: z.string().max(40),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    colorLight: z.string().regex(/^#[0-9a-f]{8}$/i),
  }),
  runId: z.string().max(40).nullable(),
  step: z.number().int().min(-1).max(MAX_STEPS),
  cursor: cursor.nullable().optional(),
}).nullable();

/** Whether a presence update is small, well formed, and about the sender alone. Watch links can send these too. */
export function isOwnPresence(update: Uint8Array, client: number): boolean {
  if (update.byteLength > MAX_PRESENCE_BYTES) return false;
  try {
    const decoder = decoding.createDecoder(update);
    if (decoding.readVarUint(decoder) !== 1 || decoding.readVarUint(decoder) !== client) return false;
    decoding.readVarUint(decoder); // How new it is.
    const state: unknown = JSON.parse(decoding.readVarString(decoder));
    return !decoding.hasContent(decoder) && presence.safeParse(state).success;
  } catch {
    return false;
  }
}
