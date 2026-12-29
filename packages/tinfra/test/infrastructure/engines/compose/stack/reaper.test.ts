import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let root = '';
const registered: string[] = [];
const server = createServer((socket) => {
  socket.on('data', (data) => {
    registered.push(String(data).trim());
    socket.write('ACK\n');
  });
  socket.on('error', () => {});
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'compose-reaper-'));
  registered.length = 0;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

afterEach(async () => {
  server.close();
  await rm(root, { recursive: true, force: true });
});

/** Runs the stacks of `owner.ts` against a `docker` that only records its arguments. */
async function stacks(mode: string, onRun = 'echo reaper') {
  const log = join(root, 'log');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  const { port } = address;
  await writeFile(
    join(root, 'docker'),
    `#!/bin/sh\necho "$*" >> '${log}'\ncase "$1" in\nrun) ${onRun} ;;\nport) echo 127.0.0.1:${port} ;;\nesac\n`,
  );
  await chmod(join(root, 'docker'), 0o755);
  const child = spawn(
    process.execPath,
    [join(import.meta.dirname, 'owner.ts'), mode, 'a', 'b', 'c'],
    { env: { ...process.env, PATH: `${root}:${process.env.PATH}`, DOCKER_HOST: '' } },
  );
  const [stdout, stderr] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, 'exit'),
  ]);
  const calls = (await readFile(log, 'utf8')).split('\n');
  return {
    stdout,
    stderr,
    warnings: stderr.split('A killed run can leave').length - 1,
    reapers: calls.filter((call) => call.startsWith('run ')).length,
    ups: calls.filter((call) => call.includes(' up -d --wait ')).length,
  };
}

describe('the reaper of Compose stacks', () => {
  it('starts once for concurrent and later stacks', async () => {
    const run = await stacks('stop');
    expect(run).toMatchObject({ reapers: 1, ups: 3, warnings: 0 });
    expect(registered).toEqual([expect.stringMatching(/^label=tinfra\.process=[\da-f-]{36}$/)]);
  });

  it('warns once when it cannot start, and the stacks start anyway', async () => {
    const run = await stacks('stop', `echo 'no socket' >&2; exit 1`);
    expect(run).toMatchObject({ reapers: 1, ups: 3, warnings: 1 });
    expect(run.stderr).toContain('no socket');
  });

  it('lets a session be cancelled while it starts, without a warning', async () => {
    // The child cancels after 300 ms, while its `docker run` is still answering.
    const run = await stacks('cancel', 'sleep 1; echo reaper');
    expect(run).toMatchObject({ stdout: 'cancelled\n', ups: 0, warnings: 0 });
  });
});
