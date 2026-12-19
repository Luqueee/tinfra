import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { runWorkspaceRuntimeConformance, sshDocker } from '../../../src';

/**
 * A stand-in for `ssh` that logs its arguments and plays a Docker host: `docker run` prints a
 * container id, `docker port` a mapping, and a tunnel listens on its local port like the real
 * one. `FAKE_SSH_FAIL` is a regular expression of the remote commands that fail.
 */
const script = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const { createServer } = require('node:net');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_SSH_LOG, JSON.stringify(args) + '\\n');
const forward = args.indexOf('-L');
if (forward >= 0) {
  if (process.env.FAKE_SSH_TUNNEL === 'dies') process.exit(255);
  createServer().listen(Number(args[forward + 1].split(':')[1]), '127.0.0.1');
  process.on('SIGTERM', () => process.exit(0));
} else {
  const command = args.at(-1);
  const failing = process.env.FAKE_SSH_FAIL;
  if (failing && new RegExp(failing).test(command)) {
    console.error('boom ' + failing);
    process.exit(1);
  }
  if (command.includes("'run'")) console.log('abc123');
  if (command.includes("'port'")) console.log('127.0.0.1:32768');
}
`;

const directory = mkdtempSync(join(tmpdir(), 'tinfra-ssh-docker-'));
const ssh = join(directory, 'ssh');
const log = join(directory, 'calls.log');
writeFileSync(ssh, script);
chmodSync(ssh, 0o755);
process.env['FAKE_SSH_LOG'] = log;

beforeEach(() => {
  writeFileSync(log, '');
  delete process.env['FAKE_SSH_FAIL'];
  delete process.env['FAKE_SSH_TUNNEL'];
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

const calls = (): string[][] =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const args: unknown = JSON.parse(line);
      return Array.isArray(args) ? args.map(String) : [];
    });
const remoteCommands = () => calls().map((args) => args.at(-1));
const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

const spec = {
  image: 'app:1',
  command: ['sh', '-c', "echo it's"],
  port: 8080,
  env: { GREETING: "it's a test" },
};
const signal = () => AbortSignal.timeout(10_000);
const open = () => sshDocker('lab', { ssh }).connect();

it('publishes the container on the host loopback and forwards it to a local port', async () => {
  const instance = await (await open()).acquire(spec, { signal: signal() });
  expect(remoteCommands().slice(0, 2)).toEqual([
    String.raw`'docker' 'run' '-d' '--rm' '--label' 'tinfra.workspace=ssh-docker' '-p' '127.0.0.1::8080' '-e' 'GREETING=it'\''s a test' 'app:1' 'sh' '-c' 'echo it'\''s'`,
    "'docker' 'port' 'abc123' '8080/tcp'",
  ]);
  const { url } = await instance.ready({ signal: signal() });
  const port = Number(new URL(url).port);
  expect(url).toBe(`http://127.0.0.1:${port}`);
  await vi.waitFor(() => expect(calls()).toHaveLength(3));
  expect(calls()[2]).toEqual([
    '-N',
    '-o',
    'BatchMode=yes',
    '-o',
    'ExitOnForwardFailure=yes',
    '-L',
    `127.0.0.1:${port}:127.0.0.1:32768`,
    'lab',
  ]);
  await vi.waitFor(async () => expect(await listening(port)).toBe(true));
  await instance.release();
  await expect(listening(port)).resolves.toBe(false);
  expect(remoteCommands().at(-1)).toBe("'docker' 'rm' '-f' 'abc123'");
});

it('reports a tunnel that ends while the workspace is held', async () => {
  process.env['FAKE_SSH_TUNNEL'] = 'dies';
  const instance = await (await open()).acquire(spec, { signal: signal() });
  await expect(instance.failed).rejects.toThrow('The SSH tunnel to "lab" ended');
  await instance.release();
  expect(remoteCommands().at(-1)).toBe("'docker' 'rm' '-f' 'abc123'");
});

it('reports ssh failures without the command, which may carry secrets', async () => {
  process.env['FAKE_SSH_FAIL'] = "'run'";
  const failure = (await open()).acquire(
    { ...spec, env: { TOKEN: 'topsecret' } },
    { signal: signal() },
  );
  await expect(failure).rejects.toThrow('ssh to "lab" failed: boom \'run\'');
  await expect(failure).rejects.not.toThrow('topsecret');
  expect(remoteCommands()).toHaveLength(1);
});

it('removes the container when the port cannot be read', async () => {
  process.env['FAKE_SSH_FAIL'] = "'port'";
  await expect((await open()).acquire(spec, { signal: signal() })).rejects.toThrow('boom');
  expect(remoteCommands().at(-1)).toBe("'docker' 'rm' '-f' 'abc123'");
});

it('reports both failures when the container cannot be removed either', async () => {
  process.env['FAKE_SSH_FAIL'] = "'port'|'rm'";
  const failure = (await open()).acquire(spec, { signal: signal() });
  await expect(failure).rejects.toBeInstanceOf(AggregateError);
  await expect(failure).rejects.toThrow('remove container abc123');
});

it('refuses a host that ssh would read as an option', () => {
  expect(() => sshDocker('-oProxyCommand=touch /tmp/x')).toThrow('Invalid SSH host');
  expect(() => sshDocker('')).toThrow('Invalid SSH host');
});

for (const check of runWorkspaceRuntimeConformance(sshDocker('lab', { ssh }), { spec }))
  it(check.name, () => check.run());
