import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Starts the real server on this machine, with an empty database of its own. */
export async function startServer(port: number, vars: Record<string, string> = {}) {
  const state = mkdtempSync(join(tmpdir(), 'collabcode-'));
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  await new Promise<void>((done, fail) =>
    spawn('npx', ['wrangler', 'd1', 'migrations', 'apply', 'collabcode', '--local', '--persist-to', state], { env, stdio: 'ignore' })
      .on('exit', (code) => (code === 0 ? done() : fail(new Error('The database could not be made.')))),
  );
  const flags = Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  const server: ChildProcess = spawn(
    'npx',
    ['wrangler', 'dev', '--local', '--port', String(port), '--persist-to', state, '--inspector-port', String(port + 1000), ...flags],
    { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  let log = '';
  server.stdout!.on('data', (d) => (log += d));
  server.stderr!.on('data', (d) => (log += d));
  const url = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 120) throw new Error(`The server did not start.\n${log}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    url,
    state,
    log: () => log,
    stop: () => {
      process.kill(-server.pid!, 'SIGTERM');
      rmSync(state, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
