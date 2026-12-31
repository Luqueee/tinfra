import { createServer } from 'node:net';
import { Effect } from 'effect';
import { it } from 'vitest';
import { spawnService, stopService } from '../../../../src/runtime/resources/processes/child';

it('stops a server after its launcher exits', async () => {
  const server = `
    const server = require('node:net').createServer();
    server.listen(0, '127.0.0.1', () =>
      console.log('TINFRA_READY http://127.0.0.1:' + server.address().port));
  `;
  const launcher = `
    const child = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(server)}], { stdio: 'inherit' });
    child.unref();
    setTimeout(() => process.exit(0), 1500);
  `;
  const child = spawnService({
    cwd: process.cwd(),
    command: [process.execPath, '-e', launcher],
    ready: { type: 'tcp' },
  });
  try {
    const url = await Promise.race([
      child.marker,
      child.stopped.then((error) => {
        throw error;
      }),
    ]);
    await child.stopped;
    await Effect.runPromise(stopService(child));
    const port = Number(new URL(url).port);
    const listener = createServer();
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(port, '127.0.0.1', resolve);
    });
    await new Promise<void>((resolve, reject) =>
      listener.close((error) => (error ? reject(error) : resolve())),
    );
  } finally {
    await Effect.runPromise(stopService(child));
  }
}, 15_000);
