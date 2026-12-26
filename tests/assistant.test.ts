import { describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import { askAssistant, describeRun } from '../server/assistant';
import { practiceBySlug } from '../shared/practice';
import type { Run } from '../shared/trace';

const bug = practiceBySlug('cart-total')!;
const run = async (): Promise<Run> => ({ id: 'r', number: 1, ranBy: 'Noor', startedAt: 0, ...(await recordJavaScript(bug.source)) });
/** A stand-in for the model that gives back a fixed answer. */
const model = (content: unknown) => ({
  AI: { run: async () => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }) },
});

describe('the assistant', () => {
  it('sees recorded values, not only the code', async () => {
    const text = describeRun(await run(), 5);
    expect(text).toContain('sum="1228" (text)');
    expect(text).toContain('4      sum = sum + item.price;');
  });
  it('turns a usable answer into a note and a fix', async () => {
    const reply = await askAssistant(model({ answer: 'Step 6 joined text.', step: 6, find: 'item.price', replace: 'Number(item.price)' }), await run(), 5, '');
    expect(reply).toEqual({ text: 'Step 6 joined text.', step: 5, fix: { find: 'item.price', replace: 'Number(item.price)' } });
  });
  it('drops a step that does not exist and a fix that does not fit', async () => {
    const reply = await askAssistant(model({ answer: 'Look here.', step: 900, find: 'item', replace: 'x' }), await run(), 2, '');
    expect(reply).toEqual({ text: 'Look here.', step: 2, fix: null });
  });
  it('says so when the answer is unreadable, spent or switched off', async () => {
    await expect(askAssistant(model('I think that…'), await run(), 0, '')).rejects.toThrow('could not read');
    const spent = { AI: { run: async () => Promise.reject(new Error('4006: you have used up your daily free allocation of 10,000 neurons')) } };
    await expect(askAssistant(spent, await run(), 0, '')).rejects.toThrow('free answers for today');
    await expect(askAssistant({}, await run(), 0, '')).rejects.toThrow('not switched on');
  });
});
