import { execFileSync } from 'node:child_process';
import { MongoClient } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { documentClient, runDocumentDriverConformance } from '../../../../src/runtime/databases';
import { mongoDriver } from '../../../../src/infrastructure/drivers/mongodb';

/** One driver against a real MongoDB started with Docker, with a root user, so it needs Docker. */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const login = 'root:s3cret';

async function ready(url: string) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const client = new MongoClient(url, { serverSelectionTimeoutMS: 1000 });
    try {
      await client.connect();
      await client.db('admin').command({ ping: 1 });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    } finally {
      await client.close().catch(() => undefined);
    }
  }
  throw new Error('The server did not become ready');
}

describe('MongoDB against a real server', () => {
  const outputs: Record<string, string> = {};
  let container = '';
  beforeAll(async () => {
    container = docker(
      'run',
      '-d',
      '--rm',
      '-p',
      '127.0.0.1::27017',
      '-e',
      'MONGO_INITDB_ROOT_USERNAME=root',
      '-e',
      'MONGO_INITDB_ROOT_PASSWORD=s3cret',
      'mongo:7',
    );
    const address = docker('port', container, '27017/tcp').split('\n')[0] ?? '';
    outputs['url'] = `mongodb://${login}@${address}/?authSource=admin`;
    await ready(outputs['url']);
  }, 120_000);
  afterAll(() => {
    if (container) docker('rm', '-f', '-v', container);
  });

  for (const check of runDocumentDriverConformance(mongoDriver, {
    outputs,
    database: 'tinfra_conf',
    prefix: 'conf_',
  }))
    it(check.name, () => check.run());

  it('serves the typed client, validating by schema', async () => {
    const schema = {
      '~standard': {
        version: 1 as const,
        vendor: 'test',
        validate: (value: unknown) =>
          typeof value === 'object' && value !== null && 'name' in value
            ? { value }
            : { issues: [{ message: 'name is required' }] },
      },
    };
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_client',
      collections: { bots: schema },
    });
    await client.insert('bots', { name: 'a' });
    expect(await client.count('bots', { name: 'a' })).toBe(1);
    await expect(client.insert('bots', {})).rejects.toThrow('name is required');
  });

  it('fails to connect without leaking the URL', async () => {
    const error = await mongoDriver
      .connect(
        { url: 'mongodb://root:s3cret@127.0.0.1:1/' },
        { database: 'x', signal: new AbortController().signal },
      )
      .catch((cause: unknown) => cause);
    expect(String(error)).toContain('MongoDB client connection failed');
    expect(String(error)).not.toContain('s3cret');
  }, 15_000);
});
