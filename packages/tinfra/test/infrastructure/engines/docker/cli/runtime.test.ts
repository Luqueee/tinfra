import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCliRuntime } from '../../../../../src/infrastructure/engines/docker/cli';

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function decodeCall(value: unknown): readonly string[] {
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string'))
    throw new Error('Expected a list of strings');
  return value;
}

async function fakeDocker(failRun = false): Promise<{
  binary: string;
  calls: () => Promise<readonly (readonly string[])[]>;
}> {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-docker-'));
  directories.push(dir);
  const log = join(dir, 'calls');
  const binary = join(dir, 'docker');
  const script = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
switch (args[0]) {
  case 'run': ${failRun ? "console.error('port allocated'); process.exitCode = 1;" : "console.log('container-id');"} break;
  case 'port': console.log('127.0.0.1:49153'); break;
  case 'exec': process.stdout.write('hello'); process.exitCode = 7; break;
  case 'logs': console.log('logs'); break;
  case 'rm': console.error('Error: No such container'); process.exitCode = 1; break;
  case 'ps': console.error('daemon unavailable'); process.exitCode = 1; break;
}
`;
  await writeFile(binary, script, { mode: 0o755 });
  return {
    binary,
    async calls(): Promise<readonly (readonly string[])[]> {
      return (await readFile(log, 'utf8'))
        .trim()
        .split('\n')
        .map((line) => decodeCall(JSON.parse(line)));
    },
  };
}

describe('Docker CLI runtime', () => {
  it('passes arguments without a shell and implements lifecycle operations', async () => {
    const fake = await fakeDocker();
    const runtime = createCliRuntime({ binary: fake.binary });
    const signal = new AbortController().signal;
    const container = await runtime.run(
      {
        image: 'image',
        labels: { owner: 'a b' },
        ports: [80],
        env: { KEY: '$(touch bad)' },
        command: ['arg; echo bad'],
      },
      { signal },
    );
    expect(container.host).toBe('127.0.0.1');
    expect(container.ports[80]).toBe(49153);
    expect(await container.exec(['false'], { signal })).toEqual({ exitCode: 7, stdout: 'hello' });
    expect(await container.logs()).toBe('logs\n');
    await container.remove({ signal });
    await container.remove({ signal });
    const calls = await fake.calls();
    expect(calls[0]?.slice(0, 4)).toEqual(['run', '-d', '--pull=missing', '--name']);
    expect(calls[0]?.slice(5)).toEqual([
      '--label',
      'owner=a b',
      '-p',
      '127.0.0.1::80',
      '-e',
      'KEY=$(touch bad)',
      '--stop-timeout',
      '10',
      'image',
      'arg; echo bad',
    ]);
    expect(calls.slice(1)).toEqual([
      ['port', 'container-id', '80/tcp'],
      ['exec', 'container-id', 'false'],
      ['logs', 'container-id'],
      ['stop', '-t', '10', 'container-id'],
      ['rm', '-f', '-v', 'container-id'],
      ['stop', '-t', '10', 'container-id'],
      ['rm', '-f', '-v', 'container-id'],
    ]);
    await expect(runtime.listByLabel({ key: 'owner', value: 'a b' })).rejects.toThrow(
      'daemon unavailable',
    );
  });

  it('passes a pinned host port and rejects invalid mappings', async () => {
    const fake = await fakeDocker();
    const runtime = createCliRuntime({ binary: fake.binary });
    const signal = new AbortController().signal;
    await runtime.run(
      { image: 'image', labels: {}, ports: [80, 81], hostPorts: { 80: 12345 } },
      { signal },
    );
    expect((await fake.calls())[0]).toEqual(
      expect.arrayContaining(['127.0.0.1:12345:80', '127.0.0.1::81']),
    );
    for (const host of [0, 65536, 1.5]) {
      await expect(
        runtime.run(
          { image: 'image', labels: {}, ports: [80], hostPorts: { 80: host } },
          { signal },
        ),
      ).rejects.toThrow('Invalid host port');
    }
    await expect(
      runtime.run(
        { image: 'image', labels: {}, ports: [80], hostPorts: { 81: 12345 } },
        { signal },
      ),
    ).rejects.toThrow('unpublished');
  });

  it('names the pinned port when Docker fails to start', async () => {
    const fake = await fakeDocker(true);
    await expect(
      createCliRuntime({ binary: fake.binary }).run(
        { image: 'image', labels: {}, ports: [80], hostPorts: { 80: 12345 } },
        { signal: new AbortController().signal },
      ),
    ).rejects.toThrow('12345');
  });

  it('removes the unique name after cancellation during run', async () => {
    const fake = await fakeDocker();
    const controller = new AbortController();
    const reason = new Error('cancelled');
    const pending = createCliRuntime({ binary: fake.binary }).run(
      { image: 'image', ports: [], labels: { owner: 'test' } },
      { signal: controller.signal },
    );
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    const calls = await fake.calls();
    expect(calls[1]).toEqual(['rm', '-f', '-v', calls[0]?.[4]]);
  });
});

describe('Docker CLI runtime host options', () => {
  it('passes the network, capabilities, anonymous volumes, stop timeout and read-only binds', async () => {
    const fake = await fakeDocker();
    const runtime = createCliRuntime({ binary: fake.binary });
    await runtime.run(
      {
        image: 'image',
        labels: {},
        ports: [],
        network: 'host',
        capDrop: ['ALL'],
        capAdd: ['SYS_ADMIN'],
        mounts: [
          { type: 'bind', source: '/etc/a.conf', target: '/etc/b.conf', readOnly: true },
          { type: 'volume', target: '/data' },
        ],
        stopTimeoutMs: 30_000,
      },
      { signal: new AbortController().signal },
    );
    const [run] = await fake.calls();
    expect(run?.slice(5)).toEqual([
      '-v',
      '/etc/a.conf:/etc/b.conf:ro',
      '-v',
      '/data',
      '--network=host',
      '--cap-drop',
      'ALL',
      '--cap-add',
      'SYS_ADMIN',
      '--stop-timeout',
      '30',
      'image',
    ]);
  });

  it('refuses ports on the host network without calling Docker', async () => {
    const fake = await fakeDocker();
    const runtime = createCliRuntime({ binary: fake.binary });
    await expect(
      runtime.run(
        { image: 'image', labels: {}, ports: [80], network: 'host' },
        { signal: new AbortController().signal },
      ),
    ).rejects.toThrow('host network');
  });
});

describe('Docker CLI runtime binds', () => {
  it('mounts the host paths it is given', async () => {
    const fake = await fakeDocker();
    const runtime = createCliRuntime({ binary: fake.binary });
    await runtime.run(
      {
        image: 'image',
        labels: {},
        ports: [],
        mounts: [{ type: 'bind', source: '/run/docker.sock', target: '/var/run/docker.sock' }],
      },
      { signal: new AbortController().signal },
    );
    const [run] = await fake.calls();
    expect(run).toContain('-v');
    expect(run).toContain('/run/docker.sock:/var/run/docker.sock');
  });
});
