import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { describe, expect, it } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { service } from '../../../../src/runtime/resources/processes';

// Listens on the socket named by argv[1] and answers with the contents of argv[2].
const server = `
const net = require('node:net');
const { readFileSync } = require('node:fs');
net.createServer((c) => c.on('error', () => {}).end(readFileSync(process.argv[2], 'utf8'))).listen(process.argv[1]);
`;

describe('service with a Unix socket', () => {
  it('writes its files into a private directory, waits for the socket and removes the directory', async () => {
    const api = service({
      command: [process.execPath, '-e', server, '{dir}/s.sock', '{dir}/config.json'],
      files: { 'config.json': '{"dir":"{dir}"}' },
      ready: { type: 'socket', path: '{dir}/s.sock', timeoutMs: 5000 },
    });
    let dir = '';
    await withSession({ api }, async (session) => {
      const socket = session.outputs.api?.socket ?? '';
      dir = socket.slice(0, -'/s.sock'.length);
      const body = await new Promise<string>((resolve, reject) => {
        const chunks: Buffer[] = [];
        connect(socket)
          .on('data', (c: Buffer) => chunks.push(c))
          .on('end', () => resolve(Buffer.concat(chunks).toString()))
          .on('error', reject);
      });
      expect(JSON.parse(body)).toEqual({ dir });
      expect(readFileSync(`${dir}/config.json`, 'utf8')).toBe(body);
    });
    expect(existsSync(dir)).toBe(false);
  });

  it('stops the process and removes the directory when the deadline is already over', async () => {
    const api = service({
      command: [process.execPath, '-e', server, '{dir}/s.sock', '{dir}/pid'],
      files: { pid: '' },
      ready: { type: 'socket', path: '{dir}/s.sock', timeoutMs: 5000 },
    });
    const lease = await api.provider.acquire(
      api.config,
      {},
      {
        id: 'api',
        session: 'aaaa',
        signal: new AbortController().signal,
        capabilities: {},
        report: () => {},
      },
    );
    // Stopping the process settles `failed`, which a session observes.
    lease.failed?.catch(() => {});
    await lease.ready({ signal: new AbortController().signal });
    const socket = lease.outputs.socket ?? '';
    await lease.release({ signal: AbortSignal.abort() });
    expect(existsSync(socket.slice(0, -'/s.sock'.length))).toBe(false);
    await expect(
      new Promise((resolve, reject) => connect(socket).on('connect', resolve).on('error', reject)),
    ).rejects.toThrow();
  });

  it('fails when the process exits before the socket exists', async () => {
    const api = service({
      command: [process.execPath, '-e', 'process.exit(3)'],
      ready: { type: 'socket', path: '{dir}/never.sock', timeoutMs: 5000 },
    });
    await expect(withSession({ api }, async () => undefined)).rejects.toThrow(
      /failed during ready/,
    );
  });

  it('refuses files without a socket probe', () => {
    expect(() =>
      service({ command: ['x'], files: { a: 'b' }, ready: { type: 'started' } }),
    ).toThrow(/files/);
  });
});
