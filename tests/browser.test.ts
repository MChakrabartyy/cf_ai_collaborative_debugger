import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordJavaScript } from '../recorder/javascript';
import type { CreatedRoom } from '../shared/api';
import { practiceBySlug } from '../shared/practice';
import { startServer } from './server';

/** The built site in a real browser. Run `npm run bundle` first. */
let server: Awaited<ReturnType<typeof startServer>>;
let browser: Browser;
const problems: string[] = [];
beforeAll(async () => {
  server = await startServer(8796);
  // Set CHROMIUM_PATH to use a browser that is already installed.
  const executablePath = process.env.CHROMIUM_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : {});
}, 90_000);
afterAll(async () => {
  await browser?.close();
  server?.stop();
});

async function person(name: string, width = 1300): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height: 850 } });
  await context.addInitScript((n) => {
    if (window === top) localStorage.setItem('collabcode.name', JSON.stringify(n));
  }, name);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => void (m.text().includes('Content Security Policy') && problems.push(m.text().slice(0, 200))));
  return page;
}
let visitors = 0;
async function room(body: object): Promise<CreatedRoom> {
  // Each room comes from another visitor, since one may only make 20 a minute.
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': `192.0.2.${++visitors}` };
  const r = await fetch(`${server.url}/api/rooms`, { method: 'POST', headers, body: JSON.stringify(body) });
  expect(r.status).toBeLessThan(300);
  return r.json() as Promise<CreatedRoom>;
}
const link = (r: CreatedRoom, key = r.editKey) => `${server.url}/r/${r.id}#k=${key}`;
const run = async (page: Page) => {
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByRole('button', { name: 'Run', exact: true }).waitFor();
};
const panel = (page: Page, name: string) => page.locator('.ide-panel-tabs').getByRole('button', { name }).click();
/** Runs code and gives back everything it printed. */
async function printed(source: string, language = 'javascript') {
  const page = await person('Ana');
  await page.goto(link(await room({ source, language })));
  await run(page);
  await page.locator('.cell').first().waitFor({ timeout: 40_000 });
  await page.getByRole('slider').press('End');
  await panel(page, 'Output');
  const text = await page.locator('.output').innerText();
  const ending = await page.locator('.tape-head').innerText();
  await page.context().close();
  return { text, ending };
}

describe('the site in a browser', { timeout: 60_000 }, () => {
  it('takes two people from a bug to its fix', async () => {
    const made = await room({ practice: 'cart-total' });
    const ana = await person('Ana');
    const theo = await person('Theo', 390);
    await ana.goto(link(made));
    await theo.goto(link(made));
    await run(ana);
    await theo.getByRole('button', { name: 'A check flagged step 6' }).click();
    await theo.getByText('sum was the number 12 and became the text "1228"', { exact: false }).waitFor();

    const colours = await ana.locator('.people .who').evaluateAll((dots) => dots.map((d) => (d as HTMLElement).style.background));
    expect(new Set(colours).size).toBe(2);
    await ana.getByRole('button', { name: 'Follow Theo' }).click();
    await ana.getByText('Step 6 of 10').waitFor();
    await ana.getByLabel('Note on step 6').fill('The mug has a text price');
    await ana.getByRole('button', { name: 'Add note' }).click();
    await panel(theo, 'Notes');
    await theo.getByText('The mug has a text price').waitFor();

    const change = { by: 'Claude', why: 'Make the price a number', find: 'price: "28"', replace: 'price: 28', kind: 'tool' };
    await fetch(`${server.url}/api/rooms/${made.id}/changes`, { method: 'POST', headers: { Authorization: `Bearer ${made.editKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(change) });
    await theo.getByRole('button', { name: 'Accept' }).click();
    await expect.poll(() => ana.locator('.cm-content').innerText()).toContain('price: 28 }');
    await run(ana);
    await theo.getByText('That is right.').waitFor();
    await ana.getByText('First differs from run 1 at step 1').waitFor();
  });

  it('shows the life of a variable, who called the function, and shared lists', async () => {
    const page = await person('Ana');
    await page.goto(link(await room({ language: 'javascript', source: 'function up(list: number[]) {\n  let sum = 0;\n  for (const n of list) sum += n;\n  return sum;\n}\nconst mine = [1, 2];\nup(mine);' })));
    await run(page);
    await page.locator('.cell', { hasText: 'return' }).click();
    const values = page.locator('.values');
    await values.getByRole('button', { name: 'sum', exact: true }).click();
    const life = page.getByRole('list', { name: 'Every value of sum' });
    await expect.poll(() => life.getByRole('button').allInnerTexts()).toEqual([expect.stringMatching(/0$/), expect.stringMatching(/1$/), expect.stringMatching(/3$/)]);
    expect(await values.innerText()).toContain('Same list as mine');
    await page.getByText('main program').click();
    expect(await page.getByRole('region', { name: 'Call stack' }).innerText()).toContain('[1, 2]');
    await life.getByRole('button').first().click();
    await expect.poll(() => page.locator('.said').innerText()).toBe('sum is 0');
    await page.context().close();
  });

  it('keeps typing through a lost connection', async () => {
    const made = await room({ source: 'let a = 1;' });
    const ana = await person('Ana');
    const theo = await person('Theo');
    await ana.goto(link(made));
    await theo.goto(link(made));
    await theo.locator('.cm-content').waitFor();
    await ana.locator('.cm-content').click();
    await ana.context().setOffline(true);
    await ana.keyboard.press('Control+End');
    await ana.keyboard.type('\nlet b = 2;');
    await theo.locator('.cm-content').click();
    await theo.keyboard.press('Control+Home');
    await theo.keyboard.type('// hello\n');
    await ana.context().setOffline(false);
    for (const page of [ana, theo]) {
      // Other people's cursors carry their names, so read the lines without them.
      const code = () => page.locator('.cm-line').evaluateAll((lines) => lines.map((l) => {
        const copy = l.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.cm-ySelectionCaret').forEach((c) => c.remove());
        return copy.textContent;
      }).join('\n'));
      await expect.poll(code, { timeout: 20_000 }).toBe('// hello\nlet a = 1;\nlet b = 2;');
    }
  });

  it('does not let a watcher type or run', async () => {
    const made = await room({ source: 'let a = 1;' });
    const page = await person('Ana');
    await page.goto(link(made, made.watchKey));
    await page.getByText('JavaScript, watch only').waitFor();
    expect(await page.getByRole('button', { name: 'Run', exact: true }).count()).toBe(0);
    expect(await page.locator('.cm-content').getAttribute('contenteditable')).toBe('false');
  });

  it('gives running code no network, storage or page', async () => {
    const { text } = await printed(`
const tries = {
  fetch: () => fetch("${server.url}/api/health"),
  socket: () => new Promise((ok, no) => { const s = new WebSocket("${server.url.replace('http', 'ws')}/x"); s.onopen = ok; s.onerror = () => no(1); }),
  script: async () => importScripts("${server.url}/runner/worker.js"),
  storage: async () => localStorage.length,
  database: () => new Promise((ok, no) => { const r = indexedDB.open("x"); r.onsuccess = ok; r.onerror = no; }),
  page: async () => document.title,
  parent: async () => parent.location.href,
};
for (const name in tries) {
  let got = "blocked";
  try { await tries[name](); got = "OPEN"; } catch (e) {}
  console.log(name, got);
}`);
    expect(text.split('\n')).toEqual(['fetch', 'socket', 'script', 'storage', 'database', 'page', 'parent'].map((n) => `${n} blocked`));
  });

  it('gives Python no network either', async () => {
    const { text } = await printed(`
import js
from pyodide.ffi import to_js
try:
    x = js.XMLHttpRequest.new()
    x.open("GET", "${server.url}/api/health", False)
    x.send()
    print("OPEN")
except BaseException as e:
    print("blocked")`, 'python');
    expect(text).toBe('blocked');
  });

  it('shows what a line printed before it failed', async () => {
    const page = await person('Ana');
    for (const source of ['let x = 1;\nconsole.log("hello"), x.y.z;', 'console.log("hello"), x.y.z;']) {
      await page.goto(link(await room({ title: 'Fails', source })));
      await run(page);
      await panel(page, 'Output');
      await page.locator('.output', { hasText: 'hello' }).waitFor();
    }
    await page.context().close();
  });

  it('uses a new link to the open room at once', async () => {
    const made = await room({ title: 'Links', source: '1' });
    const page = await person('Ana');
    await page.goto(link(made, made.watchKey));
    await page.getByText('JavaScript, watch only').waitFor();
    await page.evaluate((to) => location.assign(to), link(made));
    await page.getByRole('button', { name: 'Run', exact: true }).waitFor();
    expect(await page.getByText('watch only').count()).toBe(0);
    await page.context().close();
  });

  it('opens the room and its run even when each first request is lost', async () => {
    const made = await room({ title: 'Shaky', source: 'console.log("still here")' });
    const ana = await person('Ana');
    await ana.goto(link(made));
    await run(ana);
    await ana.locator('.cell').first().waitFor();
    const ben = await person('Ben');
    const tries = new Map<string, number>();
    await ben.route(`**/api/rooms/${made.id}{,/runs/*}`, (route) => {
      const url = route.request().url();
      const n = (tries.get(url) ?? 0) + 1;
      tries.set(url, n);
      if (n > 1) return route.continue();
      return url.includes('/runs/') ? route.fulfill({ status: 500, body: '' }) : route.abort();
    });
    await ben.goto(link(made));
    await ben.locator('.cell').first().waitFor();
    expect(tries.size).toBe(2);
    await ana.context().close();
    await ben.context().close();
  });

  it('loads the page again when the code for the room has moved', async () => {
    const page = await person('Ana');
    let lost = 0;
    await page.route('**/assets/Room-*.js', (route) => (lost++ === 0 ? route.fulfill({ status: 404, body: '' }) : route.continue()));
    await page.goto(link(await room({ source: 'console.log(1)' })));
    await page.locator('.cm-content').waitFor();
    expect(lost).toBe(2);
    await page.context().close();
  });

  it('stays on the newest run when an older one loads late', async () => {
    const made = await room({ title: 'Late', source: '1' });
    const post = async (source: string) => {
      const body = JSON.stringify({ by: 'Ben', ...(await recordJavaScript(source)) });
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${made.editKey}` };
      return (await fetch(`${server.url}/api/rooms/${made.id}/runs`, { method: 'POST', headers, body })).json() as Promise<{ id: string }>;
    };
    const old = await post('console.log("old run")');
    const page = await person('Ana');
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route(`**/runs/${old.id}`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(link(made));
    await page.locator('.cm-content').waitFor();
    await panel(page, 'Output');
    await post('console.log("new run")');
    await page.locator('.output', { hasText: 'new run' }).waitFor();
    const late = page.waitForResponse(`**/runs/${old.id}`);
    release();
    await (await late).finished();
    await page.waitForTimeout(300);
    expect(await page.locator('.output').innerText()).toContain('new run');
    await page.context().close();
  });

  it('reports an error thrown later inside a timer', async () => {
    const { ending } = await printed('setTimeout(async () => { await 0; throw new Error("boom"); }, 10);');
    expect(ending).toContain('boom');
  });
  it('reports an error thrown in a microtask', async () => {
    expect((await printed('queueMicrotask(() => { throw new Error("tiny"); });')).ending).toContain('tiny');
  });
  it('waits for a timer set through the global object', async () => {
    expect((await printed('self.setTimeout(() => globalThis.console.log("late"), 100);')).text).toContain('late');
  });

  it('shows each person where the other is typing', async () => {
    const made = await room({ title: 'Cursors', source: 'console.log(1)' });
    const [ana, ben] = [await person('Ana'), await person('Ben')];
    for (const page of [ana, ben]) await page.goto(link(made));
    await ben.locator('.cm-content').waitFor();
    await ana.locator('.cm-content').click();
    await ana.keyboard.type('x');
    await ben.locator('.cm-ySelectionInfo', { hasText: 'Ana' }).waitFor({ state: 'attached' });
    for (const page of [ana, ben]) await page.context().close();
  });

  it('keeps the owner link when the owner opens a weaker one', async () => {
    const page = await person('Ana');
    const made = await room({ title: 'Kept', source: 'console.log(1)' });
    for (const key of [made.ownerKey, made.watchKey]) {
      const tab = await page.context().newPage();
      await tab.goto(link(made, key));
      await tab.locator('.cm-content').waitFor();
    }
    await page.goto(`${server.url}/rooms`);
    expect(await page.getByRole('link', { name: 'Kept' }).getAttribute('href')).toContain(made.ownerKey);
    await page.context().close();
  });

  it('starts every Python run fresh', async () => {
    const page = await person('Ana');
    await page.goto(link(await room({ language: 'python', source: 'from decimal import getcontext, Decimal\nprint(Decimal(1) / Decimal(7))\ngetcontext().prec = 2' })));
    for (const number of [1, 2]) {
      await run(page);
      await page.locator('.tape-head select option', { hasText: `Run ${number} ` }).waitFor({ state: 'attached', timeout: 40_000 });
      await expect.poll(() => page.locator('.tape-head select').innerText()).toContain(`Run ${number}`);
    }
    await page.getByText('Same steps as run 1').waitFor();
    await page.context().close();
  });

  it('stops a loop that never ends and can run again', async () => {
    const { ending } = await printed('let i = 0;\nwhile (true) i++;');
    expect(ending).toMatch(/Stopped after/);
    const page = await person('Ana');
    await page.goto(link(await room({ language: 'python', source: 'x = 1\nwhile True:\n    pass' })));
    await run(page);
    await page.getByText(/Stopped after/).first().waitFor({ timeout: 40_000 });
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('print("back")');
    await run(page);
    await page.locator('option', { hasText: 'Run 2' }).waitFor({ state: 'attached', timeout: 40_000 });
    await page.getByRole('slider').press('End').catch(() => {});
    await panel(page, 'Output');
    await expect.poll(() => page.locator('.output').innerText()).toBe('back');
  });

  it('runs the Python practice bugs like the answer says', async () => {
    const bug = practiceBySlug('shared-basket')!;
    const { text } = await printed(bug.fixed, 'python');
    expect(text).toBe(bug.expected.join('\n'));
  });

  it('shares a replay without giving away the room', async () => {
    const page = await person('Ana');
    await page.goto(link(await room({ practice: 'cart-total' })));
    await run(page);
    await page.locator('.cell').first().waitFor();
    await page.getByRole('button', { name: 'Share' }).click();
    await page.getByRole('button', { name: 'Make a replay of run 1' }).click();
    const address = await page.getByLabel(/^Replay link/).inputValue();
    const guest = await person('Guest', 390);
    await guest.goto(`${address}#step=6`);
    await guest.getByText('Step 6 of 10').waitFor();
    expect(await guest.content()).not.toContain('#k=');
    await guest.keyboard.press('ArrowRight');
    await guest.getByText('Step 7 of 10').waitFor();
    await guest.evaluate((to) => location.assign(to), `${address}#step=3`);
    await guest.getByText('Step 3 of 10').waitFor();
  });

  it('asks Claude with the visitor\'s own key, which never reaches our server or storage', async () => {
    const page = await person('Ana');
    const toUs: string[] = [];
    let toClaude = '';
    let slow = Promise.resolve();
    let answer = () => {};
    page.on('request', (r) => r.url().startsWith(server.url) && toUs.push(r.url() + JSON.stringify(r.headers()) + (r.postData() ?? '')));
    // Stands in for Anthropic, which no test should call.
    await page.route('https://api.anthropic.com/**', async (route) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      toClaude = route.request().headers()['authorization'] ?? '';
      await slow;
      const text = JSON.stringify({ answer: 'Step 6 joined a number and text.', step: 6, find: 'price: "28"', replace: 'price: 28' });
      return route.fulfill({ headers, json: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 } } });
    });
    await page.goto(link(await room({ practice: 'cart-total' })));
    await run(page);
    await page.getByRole('button', { name: 'Ask Claude' }).click();
    await page.getByText('Sample answer').waitFor();
    await page.getByLabel('Your Anthropic API key').fill('sk-ant-only-a-test');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByRole('button', { name: 'Accept' }).waitFor();
    await page.getByText('Step 6 of 10').waitFor();
    expect(toClaude).toBe('Bearer sk-ant-only-a-test');

    // Someone else runs shorter code while Claude is still thinking about this run.
    slow = new Promise<void>((done) => (answer = done));
    await page.getByRole('button', { name: 'Ask Claude' }).click();
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    const recording = await recordJavaScript('const a = 1;');
    const at = new URL(page.url());
    const sent = await fetch(`${server.url}/api/rooms/${at.pathname.split('/')[2]}/runs`, { method: 'POST', headers: { authorization: `Bearer ${at.hash.slice(3)}`, 'content-type': 'application/json' }, body: JSON.stringify({ by: 'Ben', ...recording }) });
    expect(sent.status).toBe(201);
    await page.getByText('Step 1 of 1').waitFor();
    answer();
    await page.getByText('Step 6 of 10').waitFor();
    expect(toUs.join()).not.toContain('sk-ant');
    expect(JSON.stringify(await page.context().storageState())).not.toContain('sk-ant');
  });

  it('opens the starter program, and it is broken as it says', async () => {
    for (const [language, output] of [['JavaScript or TypeScript', '0453025 minutes'], ['Python', '25 minutes']] as const) {
      const page = await person('Ana');
      await page.goto(server.url);
      await page.getByRole('link', { name: 'Open a room' }).first().click();
      await page.getByRole('radio', { name: language }).check();
      await page.getByRole('button', { name: 'Open this in a room' }).click();
      await page.getByRole('button', { name: 'Run', exact: true }).click();
      await page.locator('.cell').last().click({ timeout: 40_000 });
      await panel(page, 'Output');
      await expect.poll(() => page.locator('.output').innerText()).toBe(output);
      await page.context().close();
    }
  });

  it('plays the example on the home page, and the fix in it is a real run', async () => {
    for (const width of [1300, 390]) {
      const page = await person('Ana', width);
      await page.goto(server.url);
      const next = page.getByRole('button', { name: 'Next step' });
      await next.hover();
      await page.mouse.down();
      await expect.poll(() => next.evaluate((el) => 'press' in el.dataset && Number(getComputedStyle(el).scale) < 1)).toBe(true);
      await page.mouse.up();
      await page.getByText('Step 7 of 10').waitFor();
      if (width < 700) await panel(page, 'Notes');
      await page.getByRole('button', { name: 'Accept' }).click();
      await page.getByRole('button', { name: 'Last step' }).click();
      await panel(page, 'Output');
      expect(await page.locator('.output').innerText()).toBe('75');
      await page.context().close();
    }
  });

  it('keeps a half-written note while the person looks elsewhere', async () => {
    const page = await person('Ana', 390);
    await page.goto(link(await room({ source: 'console.log(1);' })));
    await run(page);
    await page.locator('.cell').first().waitFor();
    await panel(page, 'Notes');
    await page.getByLabel('Note on step 1').fill('It starts here');
    await panel(page, 'Output');
    await panel(page, 'Notes');
    expect(await page.getByLabel('Note on step 1').inputValue()).toBe('It starts here');
    await page.setViewportSize({ width: 1300, height: 800 });
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    expect(await page.getByLabel('Note on step 1').inputValue()).toBe('It starts here');
    await page.getByRole('button', { name: 'Add note' }).click();
    await page.locator('.notes').getByText('It starts here').waitFor();
    expect(await page.getByLabel('Note on step 1').inputValue()).toBe('');
    await page.context().close();
  });

  it('opens each side panel, and shows the code as an older run had it', async () => {
    const page = await person('Ana');
    await page.goto(link(await room({ source: 'const a = 1;\nconsole.log(a);' })));
    await run(page);
    await page.locator('.cell').first().waitFor();
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\nconst b = 2;');
    await page.getByRole('button', { name: 'As it was in run 1' }).click();
    expect(await page.locator('.listing').innerText()).not.toContain('const b');
    await page.getByRole('button', { name: 'main.js' }).click();
    expect(await page.locator('.cm-content').innerText()).toContain('const b');
    await page.getByRole('button', { name: 'As it was in run 1' }).click();
    await run(page);
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n// still typing');
    expect(await page.locator('.cm-content').innerText()).toContain('// still typing');
    await page.getByRole('button', { name: 'Runs', exact: true }).click();
    await page.getByRole('region', { name: 'Runs' }).getByRole('button', { name: /Run 1/ }).click();
    await page.getByRole('button', { name: 'As it was in run 1' }).waitFor();
    await page.getByRole('button', { name: /^Live, 1 person/ }).click();
    await page.getByText('Nobody else is here.').waitFor();
    await page.getByRole('button', { name: 'Notes', exact: true }).click();
    expect(await page.getByLabel('Note on step 1').count()).toBe(0);
    await page.context().close();
  });

  it('opens every page on a phone and a laptop without errors or sideways scrolling', async () => {
    for (const width of [360, 1300]) {
      const page = await person('Ana', width);
      for (const path of ['/', '/new', '/practice', '/rooms', '/docs', '/limits', '/privacy', '/status', '/account', '/nowhere', '/r/aaaaaaaaaa#k=wrong', '/replay/none']) {
        await page.goto(server.url + path);
        await page.locator('h1').waitFor();
        // The real address is longer than localhost, and has to fit as well.
        await page.evaluate(() => {
          for (const code of document.querySelectorAll('p code')) code.textContent = code.textContent!.replace(location.origin, `https://${'long'.repeat(12)}.example.com`);
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}`).toBeLessThanOrEqual(width);
      }
    }
    expect(problems).toEqual([]);
  });
});
