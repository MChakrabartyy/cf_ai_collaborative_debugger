import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { readText, Refusal } from './http';
import { mcp } from './mcp';

const MAX_BODY_BYTES = 300_000;

/**
 * Answers assistants. The free plan stops an ordinary Worker after 10 ms of
 * work, and reading a long run takes more, so that work happens in here.
 */
export class ToolsObject extends DurableObject<Env> {
  override async fetch(request: Request): Promise<Response> {
    if (request.body) {
      try {
        request = new Request(request, { body: await readText(request, MAX_BODY_BYTES) });
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        return Response.json({ error: error.message }, { status: error.status });
      }
    }
    return mcp(request, this.env, this.ctx as unknown as ExecutionContext);
  }
}
