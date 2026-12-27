import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { mcp } from './mcp';

/**
 * Answers assistants. The free plan stops an ordinary Worker after 10 ms of
 * work, and reading a long run takes more, so that work happens in here.
 */
export class ToolsObject extends DurableObject<Env> {
  override fetch(request: Request): Promise<Response> {
    return mcp(request, this.env, this.ctx as unknown as ExecutionContext);
  }
}
