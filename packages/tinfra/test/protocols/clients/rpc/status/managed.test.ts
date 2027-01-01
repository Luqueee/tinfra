import { ServerCredentials } from '@grpc/grpc-js';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { grpc } from '../../../../../src/protocols/clients/rpc';
import { probe, serve } from './server';

it('binds a managed client to host and port, and groups services on one channel', async () => {
  const peer = await serve();
  const security = { kind: 'insecure' } as const;
  try {
    // A container publishes `host:port`, without a scheme.
    const factory = grpc.bind(probe, { security, endpoint: 'rpc' });
    expect(factory.endpoint).toEqual({ protocol: 'grpc', name: 'rpc' });
    await using managed = await factory({ rpc: new URL(peer.address).host });
    expect((await managed.get.call({ command: 'echo' })).command).toBe('echo');
    await expect(factory({ url: peer.address })).rejects.toThrow('needs the output "rpc"');

    await using grouped = grpc.client({
      baseUrl: peer.address,
      security,
      services: { first: probe, second: probe },
    });
    expect((await grouped.second.get.call({ command: 'echo', big: 1n })).big).toBe(1n);
    for await (const item of grouped.first.watch.open({ command: 'echo' }))
      expect(item.command).toBe('echo');
  } finally {
    await peer.close();
  }
});

const pem = (name: string) => readFile(new URL(`../fixtures/${name}.pem`, import.meta.url));

it('binds a service over TLS', async () => {
  const [ca, key] = await Promise.all([pem('localhost-cert'), pem('localhost-key')]);
  const credentials = ServerCredentials.createSsl(null, [{ cert_chain: ca, private_key: key }]);
  const peer = await serve('127.0.0.1:0', credentials);
  try {
    const factory = grpc.bind(probe, { security: { kind: 'tls', ca } });
    await using client = await factory({ url: `localhost:${peer.port}` });
    expect((await client.get.call({ command: 'echo' })).command).toBe('echo');
  } finally {
    await peer.close();
  }
});

it('reaches a service over a Unix socket', async () => {
  // Windows has no Unix socket path; the client refuses one there.
  if (process.platform === 'win32') return;
  const directory = await mkdtemp(join(tmpdir(), 'tinfra-grpc-'));
  const socketPath = join(directory, 'service.sock');
  const peer = await serve(`unix:${socketPath}`);
  try {
    const security = { kind: 'insecure' } as const;
    await using client = grpc.client({ socketPath, security, service: probe });
    expect((await client.get.call({ command: 'echo' })).command).toBe('echo');
  } finally {
    await peer.close();
    await rm(directory, { recursive: true, force: true });
  }
});
