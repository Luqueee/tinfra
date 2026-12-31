import { execFileSync } from 'node:child_process';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { keyValueClient, runKeyValueDriverConformance } from '../../../../src/runtime/databases';
import { redisDriver } from '../../../../src/infrastructure/drivers/redis';

/**
 * One driver, several servers of the Redis protocol, each started with Docker, so it needs Docker.
 * Passing the same suite on all of them is what shows the port is not shaped after one server.
 */
const servers = [
  { name: 'Redis', image: 'redis:7', args: [] },
  { name: 'Valkey', image: 'valkey/valkey:8', args: [] },
  { name: 'Dragonfly', image: 'docker.dragonflydb.io/dragonflydb/dragonfly:v2.1.0', args: [] },
];
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

async function ready(url: string) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const client = new Redis(url, { lazyConnect: true, retryStrategy: () => null });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.ping();
      client.disconnect();
      return;
    } catch {
      client.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error('The server did not become ready');
}

/** Closes, on the server, every connection that is subscribed to something. */
async function dropSubscribers(url: string) {
  const admin = new Redis(url);
  // Dragonfly has no `KILL TYPE pubsub`; the `P` flag and killing by id work on all three.
  const clients = String(await admin.call('CLIENT', 'LIST'));
  for (const [, id] of clients.matchAll(/^id=(\d+) .*\bflags=\w*P/gm))
    await admin.call('CLIENT', 'KILL', 'ID', id ?? '');
  admin.disconnect();
}

describe.each(servers)('$name against a real server', ({ image, args }) => {
  const outputs: Record<string, string> = {};
  let container = '';
  beforeAll(async () => {
    container = docker('run', '-d', '--rm', '-p', '127.0.0.1::6379', image, ...args);
    outputs['url'] = `redis://${docker('port', container, '6379/tcp').split('\n')[0] ?? ''}`;
    await ready(outputs['url']);
  }, 120_000);
  afterAll(() => {
    if (container) docker('rm', '-f', '-v', container);
  });

  // The checks are listed when the file loads, before the server exists: they read `outputs` later.
  for (const check of runKeyValueDriverConformance(redisDriver, {
    outputs,
    prefix: 'tinfra:conf:',
  }))
    it(check.name, () => check.run());

  it('serves the typed client, counting only what matches', async () => {
    await using client = await keyValueClient(redisDriver, outputs);
    await client.set('tinfra:client:a', '1');
    await client.set('tinfra:client:b', '2', { ttlMs: 60_000 });
    expect(await client.count('tinfra:client:*')).toBe(2);
    expect(await client.delete('tinfra:client:a')).toBe(true);
    expect(await client.count('tinfra:client:*')).toBe(1);
  });

  it('lists keys, reports lifetimes and reads two logical databases through the typed client', async () => {
    await using client = await keyValueClient(redisDriver, outputs);
    await using second = await client.database(2);
    await client.set('tinfra:db:a', '1', { ttlMs: 60_000 });
    await second.set('tinfra:db:b', '2');
    expect(await client.keys('tinfra:db:*')).toEqual(['tinfra:db:a']);
    expect(await second.keys('tinfra:db:*')).toEqual(['tinfra:db:b']);
    expect(await client.ttl('tinfra:db:a')).toBeGreaterThan(59_000);
    expect(await second.ttl('tinfra:db:b')).toBeNull();
    expect(await second.ttl('tinfra:db:a')).toBeUndefined();
    await expect(client.database(1_000_000)).rejects.toThrow();
    await client.delete('tinfra:db:a');
    await second.delete('tinfra:db:b');
  });

  it('receives from channels and patterns, and fails once the server drops the subscriber', async () => {
    await using client = await keyValueClient(redisDriver, outputs);
    await using numbered = await client.database(2);
    const events = await client.subscribe(['tinfra:sub', 'tinfra:p:*'], { json: z.number() });
    // A logical database does not isolate channels.
    expect(await numbered.publish('tinfra:sub', '1')).toBe(1);
    expect(await client.publish('tinfra:p:x', '2')).toBe(1);
    const within = { timeoutMs: 3000 };
    expect(await events.receive(within)).toEqual({ channel: 'tinfra:sub', message: 1 });
    expect(await events.receive(within)).toEqual({ channel: 'tinfra:p:x', message: 2 });
    await expect(events.receive({ timeoutMs: 20 })).rejects.toMatchObject({ code: 'timeout' });
    const pending = expect(events.receive(within)).rejects.toMatchObject({
      code: 'subscription_disconnected',
    });
    await dropSubscribers(outputs['url'] ?? '');
    await pending;
    // It did not subscribe again behind the reader's back.
    expect(await client.publish('tinfra:sub', '3')).toBe(0);
    await events[Symbol.asyncDispose]();
  });

  it('fails to connect without leaking the URL', async () => {
    const error = await redisDriver
      .connect({ url: 'redis://:s3cret@127.0.0.1:1' }, { signal: new AbortController().signal })
      .catch((cause: unknown) => cause);
    expect(String(error)).toContain('Redis client connection failed');
    expect(String(error)).not.toContain('s3cret');
  });
});
