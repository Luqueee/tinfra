import { execFileSync } from 'node:child_process';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
    await client.set('tinfra:client:b', '2', { ttlSeconds: 60 });
    expect(await client.count('tinfra:client:*')).toBe(2);
    expect(await client.delete('tinfra:client:a')).toBe(true);
    expect(await client.count('tinfra:client:*')).toBe(1);
  });

  it('lists keys, reports lifetimes and reads two logical databases through the typed client', async () => {
    await using client = await keyValueClient(redisDriver, outputs);
    await using second = await client.database(2);
    await client.set('tinfra:db:a', '1', { ttlSeconds: 60 });
    await second.set('tinfra:db:b', '2');
    expect(await client.keys('tinfra:db:*')).toEqual(['tinfra:db:a']);
    expect(await second.keys('tinfra:db:*')).toEqual(['tinfra:db:b']);
    expect(await client.ttl('tinfra:db:a')).toBeGreaterThan(0);
    expect(await second.ttl('tinfra:db:b')).toBeNull();
    expect(await second.ttl('tinfra:db:a')).toBeUndefined();
    await expect(client.database(1_000_000)).rejects.toThrow();
    await client.delete('tinfra:db:a');
    await second.delete('tinfra:db:b');
  });

  it('fails to connect without leaking the URL', async () => {
    const error = await redisDriver
      .connect({ url: 'redis://:s3cret@127.0.0.1:1' }, { signal: new AbortController().signal })
      .catch((cause: unknown) => cause);
    expect(String(error)).toContain('Redis client connection failed');
    expect(String(error)).not.toContain('s3cret');
  });
});
