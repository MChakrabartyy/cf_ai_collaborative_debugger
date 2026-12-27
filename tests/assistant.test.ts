import { describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import { askClaude, describeRun } from '../web/assistant';
import { practiceBySlug } from '../shared/practice';
import type { Run } from '../shared/trace';

const bug = practiceBySlug('cart-total')!;
const run = async (): Promise<Run> => ({ id: 'r', number: 1, ranBy: 'Noor', startedAt: 0, ...(await recordJavaScript(bug.source)) });
/** Stands in for Anthropic, and remembers what it was sent. */
const anthropic = (status: number, body: object, sent: Request[] = []): typeof fetch => async (url, init) => {
  sent.push(new Request(url as string, init as RequestInit));
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'x-should-retry': 'false' } });
};
const says = (answer: unknown, stop_reason = 'end_turn') => ({
  id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason, usage: { input_tokens: 1, output_tokens: 1 },
  content: [{ type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) }],
});
const failure = (type: string, message: string) => ({ type: 'error', error: { type, message } });

describe('the assistant', () => {
  it('sees recorded values, not only the code', async () => {
    const text = describeRun(await run(), 5);
    expect(text).toContain('sum="1228" (text)');
    expect(text).toContain('4      sum = sum + item.price;');
  });
  it('sends the key to Anthropic only, and turns the answer into a note and a fix', async () => {
    const sent: Request[] = [];
    const reply = await askClaude('sk-test', await run(), 5, '', anthropic(200, says({ answer: 'Step 6 joined text.', step: 6, find: 'item.price', replace: 'Number(item.price)' }), sent));
    expect(reply).toEqual({ text: 'Step 6 joined text.', step: 5, fix: { find: 'item.price', replace: 'Number(item.price)' } });
    expect(sent).toHaveLength(1);
    expect(new URL(sent[0]!.url).origin).toBe('https://api.anthropic.com');
    expect(sent[0]!.headers.get('authorization')).toBe('Bearer sk-test');
  });
  it('drops a step that does not exist and a fix that does not fit', async () => {
    const reply = await askClaude('k', await run(), 2, '', anthropic(200, says({ answer: 'Look here.', step: 900, find: 'item', replace: 'x' })));
    expect(reply).toEqual({ text: 'Look here.', step: 2, fix: null });
  });
  it('says what went wrong in plain words', async () => {
    const r = await run();
    const ask = (status: number, body: object) => askClaude('k', r, 0, '', anthropic(status, body));
    await expect(ask(200, says('I think that…'))).rejects.toThrow('could not read');
    await expect(ask(200, says('', 'refusal'))).rejects.toThrow('declined');
    await expect(ask(401, failure('authentication_error', 'invalid x-api-key'))).rejects.toThrow('did not accept this key');
    await expect(ask(400, failure('invalid_request_error', 'Your credit balance is too low'))).rejects.toThrow('no credit left');
    await expect(ask(429, failure('rate_limit_error', 'slow down'))).rejects.toThrow('rate limit');
  });
});
