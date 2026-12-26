import type { CreatedRoom } from '../shared/api';
import type { Env } from './env';
import { randomId } from './http';
import { countRoomFor, slowDown } from './limits';
import type { Seed } from './room';

export async function createRoom(env: Env, caller: string, seed: Seed): Promise<CreatedRoom> {
  await slowDown(env.CREATE_LIMIT, caller);
  await countRoomFor(env, caller);
  const id = randomId(10);
  return env.ROOMS.getByName(id).create(id, seed);
}
