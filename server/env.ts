import type { LimitsObject } from './limits-object';
import type { RoomObject } from './room';
import type { ToolsObject } from './tools';

export interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  TOOLS: DurableObjectNamespace<ToolsObject>;
  LIMITS: DurableObjectNamespace<LimitsObject>;
  DB: D1Database;
  ASSETS: Fetcher;
  /** GitHub sign-in is off until both are set. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** Only changed by tests, which stand in for GitHub. */
  GITHUB_URL?: string;
  GITHUB_API_URL?: string;
}
