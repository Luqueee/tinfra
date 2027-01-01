import Redis from 'ioredis';
import { MongoClient } from 'mongodb';
import { describe, expect, it } from 'vitest';
import { docker } from '../../../src/infrastructure/engines';
import {
  dragonfly,
  mongo,
  mysql,
  postgres,
  redis,
  valkey,
} from '../../../src/infrastructure/resources';
import { tinfra } from '../../../src/runtime/environment';

/** Two tests over one connection to each real server, so it needs Docker. */
const project = tinfra.use(docker());
const cancelled = { name: 'AbortError' };

const slow = {
  postgres: {
    server: postgres(),
    sleep: 'pg_sleep',
  },
  mysql: { server: mysql(), sleep: 'SLEEP' },
};

describe.each(['postgres', 'mysql'] as const)('two tests sharing the %s client', (name) => {
  it('stops waiting for the statement of the test that ended, and of no other', async () => {
    await using session = await project.bind('db', slow[name].server).runtime.session(['db']);
    const [first, second] = await Promise.all([session.test(['db']), session.test(['db'])]);
    const a = first.values.db.client;
    const b = second.values.db.client;
    await b.sql`SELECT 1`;

    const started = Date.now();
    const sleeping = name === 'postgres' ? a.sql`SELECT pg_sleep(3)` : a.sql`SELECT SLEEP(3)`;
    const pending = expect(sleeping).rejects.toMatchObject(cancelled);
    await first.close({ failed: true });
    await pending;
    // The server still runs the statement, which is what the other test would wait behind.
    expect(Date.now() - started).toBeLessThan(2500);
    await expect(a.sql`SELECT 1`).rejects.toMatchObject(cancelled);
    expect(await b.sql.one`SELECT 1 AS one`).toHaveProperty('one');
    await second.close();
  }, 300_000);
});

describe('two tests sharing the mongo client', () => {
  it('stops waiting for the write of the test that ended, and of no other', async () => {
    const database = mongo({ database: 'app' });
    await using session = await project.bind('db', database).runtime.session(['db']);
    const [first, second] = await Promise.all([session.test(['db']), session.test(['db'])]);
    const a = first.values.db.client;
    const b = second.values.db.client;
    await b.insert('users', { name: 'before' });
    const admin = await new MongoClient(first.values.db.url).connect();
    try {
      await admin.db('admin').command({ fsync: 1, lock: true });
      const writing = expect(a.insert('users', { name: 'pending' })).rejects.toMatchObject(
        cancelled,
      );
      await first.close({ failed: true });
      await writing;
      await expect(a.find('users')).rejects.toMatchObject(cancelled);
      expect(await b.find('users', { name: 'before' })).toHaveLength(1);
    } finally {
      await admin.db('admin').command({ fsyncUnlock: 1 });
      await admin.close();
    }
    await second.close();
  }, 300_000);
});

const stores = { redis, valkey, dragonfly };
const onDatabaseOne = (list: unknown) =>
  String(list)
    .split('\n')
    .filter((line) => line.includes(' db=1 ')).length;

describe.each(['redis', 'valkey', 'dragonfly'] as const)(
  'two tests sharing the %s client',
  (name) => {
    it('ends the reads, subscriptions and derived clients of one test only', async () => {
      await using session = await project.bind('store', stores[name]()).runtime.session(['store']);
      const [first, second] = await Promise.all([session.test(['store']), session.test(['store'])]);
      const a = first.values.store.client;
      const b = second.values.store.client;
      const [inA, inB] = await Promise.all([a.subscribe(['jobs']), b.subscribe(['jobs'])]);
      const [leased, kept] = await Promise.all([a.database(1), b.database(1)]);
      await kept.set('job', 'kept');
      await a.set('job', 'shared');
      const admin = new Redis(first.values.store.url);
      try {
        const receiving = expect(inA.receive({ timeoutMs: 60_000 })).rejects.toMatchObject(
          cancelled,
        );
        await admin.call('CLIENT', 'PAUSE', '1000');
        const reading = expect(a.get('job')).rejects.toMatchObject(cancelled);
        const subscribing = expect(a.subscribe(['other'])).rejects.toMatchObject(cancelled);
        await first.close({ failed: true });
        await Promise.all([receiving, reading, subscribing]);
        // Of the two connections to database 1, only the one of the other test is left.
        const derived = async () => onDatabaseOne(await admin.call('CLIENT', 'LIST'));
        // The server answers again once the pause is over.
        await expect.poll(derived, { timeout: 5000 }).toBe(1);
      } finally {
        admin.disconnect();
      }
      await expect(leased.get('job')).rejects.toMatchObject(cancelled);
      await expect(a.get('job')).rejects.toMatchObject(cancelled);

      expect(await b.get('job')).toBe('shared');
      expect(await kept.get('job')).toBe('kept');
      await expect.poll(() => b.channels()).toEqual(['jobs']);
      expect(await b.publish('jobs', 'still here')).toBe(1);
      expect((await inB.receive({ timeoutMs: 5000 })).message).toBe('still here');
      await second.close();
    }, 300_000);
  },
);
