import type { CreatedRoom } from '../shared/api';
import type { Env } from './env';
import { randomId } from './http';
import { countBytes, countRoomFor, slowDown, visitorOf } from './limits';
import { type Seed, STORAGE_BLOCK } from './room';

export async function createRoom(env: Env, caller: string, seed: Seed): Promise<CreatedRoom> {
  await slowDown(env, 'rooms', caller);
  await countRoomFor(env, caller);
  await countBytes(env, await visitorOf(caller), 'rooms', STORAGE_BLOCK);
  const id = randomId(10);
  return env.ROOMS.getByName(id).create(id, seed);
}
