import { execFileSync } from 'node:child_process';
import { MongoClient, ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { mongoDriver } from '../../../../src/infrastructure/drivers/mongodb';
import { misuse } from '../../../runtime/databases/support';
import { documentClient } from '../../../../src/runtime/databases/documents/collections';

/** What the driver and its client do against a real MongoDB with a root user, so it needs Docker. */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const login = 'root:s3cret';
const signal = () => new AbortController().signal;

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

  it('serves the typed client, validating by schema', async () => {
    const schema = z.object({ name: z.string() });
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_client',
      collections: { bots: schema },
      signal: signal(),
    });
    await client.insert('bots', { name: 'a' });
    expect(await client.count('bots', { name: 'a' })).toBe(1);
    const invalid = misuse(client, 'insert', 'bots', {});
    await expect(Promise.resolve(invalid)).rejects.toThrow('does not match its schema');
  });

  it('refuses a document whose _id the database already has', async () => {
    const options = { database: 'tinfra_taken', signal: signal() };
    await using client = await documentClient(mongoDriver, outputs, options);
    await client.insert('taken', { _id: 'a' });
    await expect(client.insert('taken', { _id: 'a' })).rejects.toThrow('duplicate key');
  });

  it('checks with the codec options of the connection URL', async () => {
    const url = `${outputs['url']}&ignoreUndefined=true`;
    const collections = { lenient: z.object({ value: z.string().optional() }) };
    const options = { database: 'tinfra_lenient', collections, signal: signal() };
    await using client = await documentClient(mongoDriver, { url }, options);
    await client.insert('lenient', { value: undefined });
    const found = await client.find('lenient');
    expect(found).toHaveLength(1);
    expect(found[0]).not.toHaveProperty('value');
  });

  it('refuses a schema that writes into the bytes of an ObjectId', async () => {
    const things = z.custom<Record<string, unknown>>().superRefine((given) => {
      if (given['_id'] instanceof ObjectId) given['_id'].id[0] = 255;
    });
    const options = { database: 'tinfra_bytes', collections: { things }, signal: signal() };
    await using db = await documentClient(mongoDriver, outputs, options);
    await expect(db.insert('things', { _id: new ObjectId() })).rejects.toThrow('changes _id');
    expect(await db.count('things')).toBe(0);
  });

  it('fails to connect without leaking the URL', async () => {
    const error = await mongoDriver
      .connect({ url: 'mongodb://root:s3cret@127.0.0.1:1/' }, { database: 'x', signal: signal() })
      .catch((cause: unknown) => cause);
    expect(String(error)).toContain('MongoDB client connection failed');
    expect(String(error)).not.toContain('s3cret');
  }, 15_000);
});
