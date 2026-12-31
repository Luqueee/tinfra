import { execFileSync } from 'node:child_process';
import { Binary, MongoClient, UUID } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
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

/** Registers the tests of the stored form on the server of `outputs`. */
function storedForms(outputs: Record<string, string>) {
  it.each<[string, z.ZodType, unknown]>([
    ['a Buffer', z.instanceof(Buffer), Buffer.from('a')],
    ['an optional field given as undefined', z.string().optional(), undefined],
    ['a bigint', z.bigint(), 1n],
  ])('refuses before writing what the typed client could not read back: %s', async (...given) => {
    const [name, field, value] = given;
    const collection = name.replaceAll(' ', '_');
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_forms',
      collections: { [collection]: z.object({ value: field }) },
    });
    await expect(client.insert(collection, { value })).rejects.toThrow(
      'has to describe the stored document',
    );
    expect(await client.count(collection)).toBe(0);
  });

  const typed = (name: string, field: z.ZodType) =>
    documentClient(mongoDriver, outputs, {
      database: 'tinfra_typed',
      collections: { [name]: z.object({ value: field }) },
    });

  it.each([0, 2, 5, 128])('keeps a Binary of subtype %i', async (subtype) => {
    const value = new Binary(Buffer.from('a'), subtype);
    await using client = await typed(`subtype${subtype}`, z.instanceof(Binary));
    await client.insert(`subtype${subtype}`, { value });
    expect(await client.find(`subtype${subtype}`)).toMatchObject([{ value }]);
  });

  it('keeps a UUID', async () => {
    const value = new UUID();
    await using client = await typed('ids', z.instanceof(UUID));
    await client.insert('ids', { value });
    expect(await client.find('ids')).toMatchObject([{ value }]);
  });

  it('inserts bytes a union admits in both forms, and gives them as a read does', async () => {
    await using client = await typed(
      'either',
      z.union([z.instanceof(Buffer), z.instanceof(Binary)]),
    );
    const inserted = await client.insert('either', { value: Buffer.from('a') });
    expect(inserted).toMatchObject({ value: new Binary(Buffer.from('a')) });
    expect(await client.find('either')).toStrictEqual([inserted]);
    expect(await client.count('either')).toBe(1);
  });

  it('checks the generated _id a read would give, before writing', async () => {
    const strict = z.strictObject({ n: z.number() });
    const named = z.object({ _id: z.string().optional(), n: z.number() });
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_ids',
      collections: { strict, named },
    });
    await expect(client.insert('strict', { n: 1 })).rejects.toThrow('schema of strict');
    expect(await client.count('strict')).toBe(0);
    await client.insert('named', { n: 1 });
    expect((await client.find('named'))[0]?.['_id']).toMatch(/^[0-9a-f]{24}$/);
  });
}

/** Registers the tests of the identity and the options a stored document is written with. */
function storedIdentities(outputs: Record<string, string>) {
  it('writes under the very _id it validated', async () => {
    let first: string | undefined;
    const things = z
      .object({ _id: z.string().optional(), n: z.number() })
      .refine(({ _id }) => _id === undefined || (first ??= _id) === _id, 'another _id');
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_identity',
      collections: { things },
    });
    const inserted = await client.insert('things', { n: 1 });
    expect(inserted['_id']).toBe(first);
    expect(await client.find('things')).toStrictEqual([inserted]);
  });

  it('inserts a document whose schema refuses the written bytes beside an _id', async () => {
    const things = z.union([
      z.strictObject({ value: z.instanceof(Buffer) }),
      z.object({ _id: z.string(), value: z.instanceof(Binary) }),
    ]);
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_either',
      collections: { things },
    });
    const inserted = await client.insert('things', { value: Buffer.from('a') });
    expect(inserted).toMatchObject({ value: new Binary(Buffer.from('a')) });
    expect(await client.find('things')).toStrictEqual([inserted]);
    expect(await client.count('things')).toBe(1);
  });

  it('rejects when the database refuses the prepared document', async () => {
    await using client = await documentClient(mongoDriver, outputs, {
      database: 'tinfra_taken',
      collections: { taken: z.object({ _id: z.string() }) },
    });
    await client.insert('taken', { _id: 'a' });
    await expect(client.insert('taken', { _id: 'a' })).rejects.toThrow('duplicate key');
  });

  it('checks with the codec options of the connection URL', async () => {
    const url = `${outputs['url']}&ignoreUndefined=true`;
    await using client = await documentClient(
      mongoDriver,
      { url },
      {
        database: 'tinfra_typed',
        collections: { lenient: z.object({ value: z.string().optional() }) },
      },
    );
    await client.insert('lenient', { value: undefined });
    const found = await client.find('lenient');
    expect(found).toHaveLength(1);
    expect(found[0]).not.toHaveProperty('value');
  });

  it('leaves documents without a schema as before', async () => {
    await using client = await documentClient(mongoDriver, outputs, { database: 'tinfra_free' });
    await client.insert('things', { bytes: Buffer.from('a'), gone: undefined });
    expect(await client.find('things')).toMatchObject([
      { bytes: new Binary(Buffer.from('a')), gone: null },
    ]);
  });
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

  describe('what the typed client would read back', () => {
    storedForms(outputs);
    storedIdentities(outputs);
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
