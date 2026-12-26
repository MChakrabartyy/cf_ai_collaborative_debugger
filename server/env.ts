import type { Models } from './assistant';
import type { RoomObject } from './room';

export interface Env extends Models {
  ROOMS: DurableObjectNamespace<RoomObject>;
  DB: D1Database;
  ASSETS: Fetcher;
  /** Every request to the API and /mcp, per visitor. */
  REQUEST_LIMIT?: RateLimit;
  CREATE_LIMIT?: RateLimit;
  ASK_LIMIT?: RateLimit;
  /** GitHub sign-in is off until both are set. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Only changed by tests, which stand in for GitHub. */
  GITHUB_URL?: string;
  GITHUB_API_URL?: string;
}
