import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { runWorkspaceRuntimeConformance, sshDocker } from '../../../src';

/**
 * A stand-in for `ssh` that logs its arguments and plays a Docker host: `docker create` prints a
 * container id, `docker start` the name, `docker port` a mapping, and a tunnel listens on its local
 * port like the real one. `FAKE_SSH_FAIL` is a regular expression of the remote commands that fail,
 * `FAKE_SSH_SILENT` of those that fail without a message and `FAKE_SSH_HANG` of those that hang for
 * 20 seconds. `FAKE_SSH_GONE` makes `docker rm` report a missing container, as older Docker does.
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
  const silent = process.env.FAKE_SSH_SILENT;
  if (silent && new RegExp(silent).test(command)) process.exit(255);
  const hanging = process.env.FAKE_SSH_HANG;
  if (hanging && new RegExp(hanging).test(command)) return setTimeout(() => {}, 20_000);
  if (process.env.FAKE_SSH_GONE && command.includes("'rm'")) {
    console.error('Error response from daemon: No such container: ' + command);
    process.exit(1);
  }
  if (command.includes("'create'")) console.log('abc123');
  if (command.includes("'start'")) console.log(command.split(' ').at(-1));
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
  delete process.env['FAKE_SSH_SILENT'];
  delete process.env['FAKE_SSH_HANG'];
  delete process.env['FAKE_SSH_GONE'];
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
/** The name `docker create` gave the container, quoted as every later command repeats it. */
const container = () =>
  /'--name' ('tinfra-[\da-f-]{36}')/.exec(remoteCommands()[0] ?? '')?.[1] ?? 'no container';
const removal = () => `'docker' 'rm' '-f' ${container()}`;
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
  expect(remoteCommands().slice(0, 3)).toEqual([
    `'docker' 'create' '--name' ${container()} ` +
      String.raw`'--rm' '--label' 'tinfra.workspace=ssh-docker' '-p' '127.0.0.1::8080' '-e' 'GREETING=it'\''s a test' 'app:1' 'sh' '-c' 'echo it'\''s'`,
    `'docker' 'start' ${container()}`,
    `'docker' 'port' ${container()} '8080/tcp'`,
  ]);
  const { url } = await instance.ready({ signal: signal() });
  const port = Number(new URL(url).port);
  expect(url).toBe(`http://127.0.0.1:${port}`);
  await vi.waitFor(() => expect(calls()).toHaveLength(4));
  expect(calls()[3]).toEqual([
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
  expect(remoteCommands().at(-1)).toBe(removal());
});

it('reports a tunnel that ends while the workspace is held', async () => {
  process.env['FAKE_SSH_TUNNEL'] = 'dies';
  const instance = await (await open()).acquire(spec, { signal: signal() });
  await expect(instance.failed).rejects.toThrow('The SSH tunnel to "lab" ended');
  await instance.release();
  expect(remoteCommands().at(-1)).toBe(removal());
});

it('reports ssh failures without the command, which may carry secrets', async () => {
  process.env['FAKE_SSH_FAIL'] = "'create'";
  const failure = (await open()).acquire(
    { ...spec, env: { TOKEN: 'topsecret' } },
    { signal: signal() },
  );
  await expect(failure).rejects.toThrow('ssh to "lab" failed: boom \'create\'');
  await expect(failure).rejects.not.toThrow('topsecret');
  expect(remoteCommands().slice(1)).toEqual([removal()]);
});

const secret = { ...spec, env: { TOKEN: 'topsecret' } };
/** The rejection of `acquiring`, checked to hold the secret nowhere. */
const rejectionWithoutSecret = async (acquiring: Promise<unknown>): Promise<unknown> => {
  const error = await acquiring.then(
    () => {
      throw new Error('The workspace was acquired');
    },
    (reason: unknown) => reason,
  );
  expect(String(error)).not.toContain('topsecret');
  expect(inspect(error, { depth: null, showHidden: true })).not.toContain('topsecret');
  return error;
};

it('removes the container when ssh is cut after creating it, without repeating the command', async () => {
  process.env['FAKE_SSH_SILENT'] = "'create'";
  const acquiring = (await open()).acquire(secret, { signal: signal() });
  await expect(rejectionWithoutSecret(acquiring)).resolves.toHaveProperty(
    'message',
    'ssh to "lab" failed: exit code 255',
  );
  expect(remoteCommands().slice(1)).toEqual([removal()]);
});

it('removes the container when ssh is cut while starting it', async () => {
  process.env['FAKE_SSH_SILENT'] = "'start'";
  await expect((await open()).acquire(spec, { signal: signal() })).rejects.toThrow(
    'ssh to "lab" failed: exit code 255',
  );
  expect(remoteCommands().slice(2)).toEqual([removal()]);
});

it('removes the container of a cancelled start and rejects with the abort reason', async () => {
  process.env['FAKE_SSH_HANG'] = "'create'";
  const controller = new AbortController();
  const reason = new Error('cancelled');
  const acquiring = (await open()).acquire(secret, { signal: controller.signal });
  const rejection = rejectionWithoutSecret(acquiring);
  await vi.waitFor(() => expect(calls()).toHaveLength(1), { timeout: 10_000 });
  controller.abort(reason);
  await expect(rejection).resolves.toBe(reason);
  expect(remoteCommands().slice(1)).toEqual([removal()]);
});

it('names why ssh could not be started', async () => {
  const runtime = sshDocker('lab', { ssh: join(directory, 'missing') });
  const acquiring = (await runtime.connect()).acquire(secret, { signal: signal() });
  const unavailable = { message: 'ssh to "lab" failed: ENOENT' };
  await expect(rejectionWithoutSecret(acquiring)).resolves.toMatchObject({
    errors: [unavailable, unavailable],
  });
});

it('rejects a null byte without repeating the argument', async () => {
  const acquiring = (await open()).acquire(
    { ...spec, env: { TOKEN: 'topsecret\0' } },
    { signal: signal() },
  );
  await expect(rejectionWithoutSecret(acquiring)).resolves.toHaveProperty(
    'message',
    'An argument for the SSH host cannot contain a null byte',
  );
});

it('removes the container when the port cannot be read', async () => {
  process.env['FAKE_SSH_FAIL'] = "'port'";
  await expect((await open()).acquire(spec, { signal: signal() })).rejects.toThrow('boom');
  expect(remoteCommands().at(-1)).toBe(removal());
});

it('takes a container that is already gone as removed', async () => {
  process.env['FAKE_SSH_FAIL'] = "'port'";
  process.env['FAKE_SSH_GONE'] = 'yes';
  await expect((await open()).acquire(spec, { signal: signal() })).rejects.toHaveProperty(
    'message',
    'ssh to "lab" failed: boom \'port\'',
  );
});

it('reports both failures when the container cannot be removed either', async () => {
  process.env['FAKE_SSH_FAIL'] = "'port'|'rm'";
  const error: unknown = await (
    await open()
  )
    .acquire(spec, { signal: signal() })
    .catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(AggregateError);
  const both = { message: `ssh to "lab" failed: boom 'port'|'rm'` };
  expect(error).toMatchObject({ errors: [both, both] });
  expect(String(error)).toContain(`remove container ${container().slice(1, -1)}`);
});

it('refuses a host that ssh would read as an option', () => {
  expect(() => sshDocker('-oProxyCommand=touch /tmp/x')).toThrow('Invalid SSH host');
  expect(() => sshDocker('')).toThrow('Invalid SSH host');
});

for (const check of runWorkspaceRuntimeConformance(sshDocker('lab', { ssh }), { spec }))
  it(check.name, () => check.run());
