import { execFileSync } from 'node:child_process';
import { MongoClient, ObjectId } from 'mongodb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { openCollections } from '../../../../src/runtime/databases/documents/collections';
import { runCollectionDriverConformance } from '../../../../src/runtime/databases/documents/conformance';
import { mongoCollections } from '../../../../src/infrastructure/drivers/mongodb/driver';
import { misuse } from '../../../runtime/databases/support';

/** The collection driver against a real MongoDB with a root user, so it needs Docker. */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const signal = () => new AbortController().signal;
const outputs: Record<string, string> = {};
let container = '';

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
  outputs['url'] = `mongodb://root:s3cret@${address}/?authSource=admin`;
  await ready(outputs['url']);
}, 120_000);
afterAll(() => {
  if (container) docker('rm', '-f', '-v', container);
});

describe('MongoDB collections with exact identity', () => {
  for (const check of runCollectionDriverConformance(mongoCollections, {
    outputs,
    database: 'tinfra_conf',
    prefix: 'exact_',
  }))
    it(check.name, () => check.run());

  it('keeps an ObjectId one, and a string with its spelling another document', async () => {
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      signal: signal(),
    });
    const generated = await db.insert('mixed', { kind: 'generated' });
    expect(generated['_id']).toBeInstanceOf(ObjectId);
    const hex = String(generated['_id']);
    const spelled = await db.insert('mixed', { _id: hex, kind: 'spelled' });
    expect(await db.get('mixed', generated['_id'])).toStrictEqual(generated);
    expect(await db.get('mixed', new ObjectId(hex))).toStrictEqual(generated);
    expect(await db.get('mixed', hex)).toStrictEqual(spelled);
    expect(await db.count('mixed', { _id: hex })).toBe(1);
    expect((await db.find('mixed')).map((item) => item['kind'])).toEqual(['spelled', 'generated']);
  });

  it('keeps a boolean identity, and takes no operator for one', async () => {
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      signal: signal(),
    });
    const off = await db.insert('flags', { _id: false, kind: 'boolean' });
    await db.insert('flags', { _id: 'false', kind: 'text' });
    expect(off).toStrictEqual({ _id: false, kind: 'boolean' });
    expect(await db.get('flags', false)).toStrictEqual(off);
    expect(await db.get('flags', true)).toBeUndefined();
    expect(await db.count('flags', { _id: false })).toBe(1);
    await expect(misuse(db, 'get', 'flags', { $ne: null })).rejects.toThrow('must be');
    await expect(misuse(db, 'count', 'flags', { _id: { $ne: null } })).rejects.toThrow('must be');
    await expect(misuse(db, 'insert', 'flags', { _id: { $gt: '' } })).rejects.toThrow('_id');
  });

  it('validates what is written and read, keeping dates, bigint and the _id a schema omits', async () => {
    const things = z.object({
      name: z.string().trim(),
      at: z.date(),
      big: z.bigint(),
      note: z.string().optional(),
      tags: z.array(z.string()),
    });
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      collections: { things },
      signal: signal(),
    });
    const at = new Date('2024-02-29T23:59:59.123Z');
    const stored = await db.insert('things', {
      name: ' a ',
      at,
      big: 9_223_372_036_854_775_807n,
      note: undefined,
      tags: ['x'],
    });
    expect(stored).toStrictEqual({
      name: 'a',
      at,
      big: 9_223_372_036_854_775_807n,
      tags: ['x'],
      _id: stored['_id'],
    });
    expect(stored['_id']).toBeInstanceOf(ObjectId);
    expect(await db.get('things', stored['_id'])).toStrictEqual(stored);
    expect(await db.one('things', { name: 'a', _id: stored['_id'] })).toStrictEqual(stored);
    expect(await db.count('things', { name: 'zz' })).toBe(0);
  });

  it('cancels and closes', async () => {
    const controller = new AbortController();
    await using db = await openCollections(mongoCollections, outputs, {
      database: 'tinfra_rows',
      signal: controller.signal,
    });
    controller.abort(new Error('the test timed out'));
    await expect(db.count('things')).rejects.toThrow('the test timed out');
  });
});
