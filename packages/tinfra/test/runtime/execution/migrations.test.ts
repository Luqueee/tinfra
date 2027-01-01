import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Resource } from '../../../src';
import { tinfra } from '../../../src/runtime/environment';
import { withSession } from '../../../src/runtime/execution';
import { job } from '../../../src/runtime/resources/processes';

type Url = { url: string };

let dir: string;
let ran: string;
let log: string[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tinfra-migrations-'));
  ran = join(dir, 'ran');
  log = [];
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const script = (code: string) => [process.execPath, '-e', code];
const write = () =>
  `require('node:fs').appendFileSync(${JSON.stringify(ran)}, process.env.DATABASE_URL + '\\n')`;
/** A command that records the database it got, then exits with `code`. */
const record = (code = 0) => script(`${write()};process.exit(${code})`);
const runs = async () => (await readFile(ran, 'utf8').catch(() => '')).split('\n').filter(Boolean);

function database(extra: Partial<Resource<Url>> = {}): Resource<Url> {
  return {
    kind: 'db',
    config: {},
    inputs: {},
    provider: {
      kind: 'db',
      ownership: 'owned',
      outputs: ['url'],
      async acquire(_config, _inputs, { id }) {
        log.push(`acquire ${id}`);
        return {
          outputs: { url: `fake://${id}` },
          ready: async () => {},
          release: async () => void log.push(`release ${id}`),
        };
      },
    },
    ...extra,
  };
}

/** Starts after `db` and records what its migration had done by then. */
function consumer(db: Resource): Resource<Url> {
  return database({
    dependsOn: [db],
    provider: {
      kind: 'app',
      ownership: 'owned',
      outputs: ['url'],
      async acquire() {
        log.push(`app after ${(await runs()).join()}`);
        return { outputs: { url: 'fake://app' }, ready: async () => {}, release: async () => {} };
      },
    },
  });
}

const borrowed: Resource<Url>['provider'] = { ...database().provider, ownership: 'borrowed' };
const noUrl: Resource<Url>['provider'] = { ...database().provider, outputs: [] };
const isolation = {
  prepare: async (outputs: Readonly<Record<string, string>>) => ({
    outputs,
    release: async () => void log.push('drop template'),
  }),
  fork: async (outputs: Readonly<Record<string, string>>) => ({
    outputs,
    release: async () => {},
  }),
};

const rejected: readonly [string, object, string][] = [
  ['an empty command', { data: 'new', migrate: [] }, 'invalid_options'],
  ['a command without a program', { data: 'new', migrate: [''] }, 'invalid_options'],
  ['a blank program', { data: 'new', migrate: ['  '] }, 'invalid_options'],
  ['an argument with NUL', { data: 'new', migrate: ['m', 'a\0b'] }, 'invalid_options'],
  [
    'a sparse command',
    { data: 'new', migrate: Object.assign(['m'], { 2: 'a' }) },
    'invalid_options',
  ],
  [
    'a command that also reads as another one',
    { data: 'new', migrate: Object.assign(['m'], { command: ['other'], history: 'migrator' }) },
    'invalid_options',
  ],
  ['an unknown history', { migrate: { command: ['m'], history: 'none' } }, 'invalid_options'],
  [
    'a second policy',
    { migrate: { command: ['m'], history: 'migrator', mode: 'versioned' } },
    'invalid_options',
  ],
  ['an unknown data policy', { data: 'fresh' }, 'invalid_options'],
  ['the retired schema.migrate', { schema: { migrate: ['m'] } }, 'invalid_options'],
  ['borrowed data', { provider: borrowed, migrate: ['m'], data: 'new' }, 'migration_failed'],
  [
    'borrowed data with a migrator',
    { provider: borrowed, migrate: { command: ['m'], history: 'migrator' } },
    'migration_failed',
  ],
  [
    'borrowed schema.migrate',
    { provider: borrowed, schema: { migrate: ['m'] } },
    'migration_failed',
  ],
  ['data of unknown age', { migrate: ['m'] }, 'migration_failed'],
  ['retained data', { migrate: ['m'], data: 'retained' }, 'migration_failed'],
  ['a database without url', { provider: noUrl, migrate: ['m'], data: 'new' }, 'missing_output'],
  [
    'isolation without a private template',
    { isolation, isolate: 'test', migrate: ['m'], data: 'new' },
    'isolation_unsupported',
  ],
];

describe('migration preflight', () => {
  it.each(rejected)('rejects %s before anything is acquired', async (_name, extra, code) => {
    const environment = { first: database(), db: Object.assign(database(), extra) };
    await expect(withSession(environment, async () => {})).rejects.toMatchObject({ code });
    await expect(
      tinfra
        .bind('first', environment.first)
        .bind('db', environment.db)
        .runtime.host(undefined, { preload: ['first', 'db'] }),
    ).rejects.toMatchObject({ code });
    expect(log).toEqual([]);
  });

  it('rejects a job that runs the very command of the migration it waits for', async () => {
    const migrate = record();
    const db = database({ data: 'new', migrate });
    const seed = job({ command: migrate, dependsOn: [db] });
    await expect(withSession({ db, seed }, async () => {})).rejects.toMatchObject({
      code: 'invalid_options',
    });
    expect(log).toEqual([]);
    const other = job({ command: [...migrate], dependsOn: [db] });
    const server = database({
      config: { command: migrate },
      dependsOn: [db],
      provider: { ...database().provider, kind: 'process' },
    });
    await withSession({ db, other, server }, async () => {});
  });
});

describe('migration run', () => {
  it('runs once on a new database, after it is ready and before what waits for it', async () => {
    const db = database({ data: 'new', migrate: record() });
    await withSession({ db, app: consumer(db) }, async () => {});
    expect(log).toContain('app after fake://db');
    expect(await runs()).toEqual(['fake://db']);
  });

  it('runs a migrator that keeps its own history on retained data', async () => {
    const migrate = { command: record(), history: 'migrator' } as const;
    await withSession({ db: database({ data: 'retained', migrate }) }, async () => {});
    expect(await runs()).toEqual(['fake://db']);
  });

  it('fails the start with the migration error and releases without starting dependents', async () => {
    const db = database({ data: 'new', migrate: record(3) });
    await expect(withSession({ db, app: consumer(db) }, async () => {})).rejects.toMatchObject({
      phase: 'ready',
      cause: { code: 'migration_failed' },
    });
    expect(log).toEqual(['acquire db', 'release db']);
  });

  it('migrates the private template of an isolated database, and removes it if that fails', async () => {
    const templated = { ...isolation, templateUrl: () => 'fake://template' };
    const db = database({ isolation: templated, isolate: 'test', migrate: record(1) });
    await expect(withSession({ db }, async () => {})).rejects.toMatchObject({
      cause: { code: 'migration_failed' },
    });
    expect(await runs()).toEqual(['fake://template']);
    expect(log).toEqual(['acquire db', 'drop template', 'release db']);
  });

  it('runs once for concurrent first requests', async () => {
    const t = tinfra.bind('db', database({ data: 'new', migrate: record() }));
    await using lab = await t.start({ needs: [] });
    await Promise.all([lab.get('db'), lab.get('db')]);
    expect(await runs()).toEqual(['fake://db']);
  });

  it('runs once on each new instance of a fresh database', async () => {
    const db = database({ data: 'new', migrate: record() });
    const t = tinfra.bind('db', db, { fresh: 'test' });
    await using session = await t.runtime.session(['db']);
    const tests = await Promise.all([session.test(['db']), session.test(['db'])]);
    expect(await runs()).toEqual(['fake://db', 'fake://db']);
    await Promise.all(tests.map((test) => test.close()));
  });

  it('never migrates a copy again, not even after keeping one of a failed test', async () => {
    const kept = {
      ...isolation,
      keeps: true as const,
      templateUrl: () => 'fake://template',
      fork: async (outputs: Readonly<Record<string, string>>) => ({
        outputs,
        release: async () => {},
        keep: () => 'kept copy',
      }),
    };
    const db = database({ isolation: kept, migrate: record() });
    const t = tinfra.bind('db', db, { isolate: 'test', keep: 'on-failure' });
    await using session = await t.runtime.session(['db']);
    await (await session.test(['db'])).close({ failed: true });
    await (await session.test(['db'])).close();
    expect(await runs()).toEqual(['fake://template']);
  });

  it('does not replay a failed migration when the database is asked for again', async () => {
    const t = tinfra.bind('db', database({ data: 'new', migrate: record(1) }));
    await using lab = await t.start({ needs: [] });
    await expect(lab.get('db')).rejects.toThrow();
    await expect(lab.get('db')).rejects.toThrow();
    expect(await runs()).toHaveLength(1);
  });

  it('stops the command and releases the database when the session is cancelled', async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    const migrate = script(`${write()};setInterval(() => {}, 1000)`);
    const session = withSession({ db: database({ data: 'new', migrate }) }, async () => {}, {
      signal: controller.signal,
    });
    session.catch(() => {});
    while ((await runs()).length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort(reason);
    await expect(session).rejects.toMatchObject({ cause: reason });
    expect(log).toEqual(['acquire db', 'release db']);
  });
});

describe('a migration and the bound of the start', () => {
  it('ends a command that outlives the bound before the database is released', async () => {
    const pidFile = join(dir, 'pid');
    const migrate = script(
      `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));setInterval(() => {}, 1000)`,
    );
    /** Signal 0 only asks whether the process that the command started still exists. */
    const running = async () => {
      const pid = Number(await readFile(pidFile, 'utf8'));
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const provider: Resource<Url>['provider'] = {
      ...database().provider,
      acquire: async () => ({
        outputs: { url: 'fake://db' },
        ready: async () => {},
        release: async () => void log.push(`release while running: ${await running()}`),
      }),
    };
    const db = database({ data: 'new', migrate, provider, startupTimeoutMs: 2000 });
    await expect(withSession({ db }, async () => {})).rejects.toMatchObject({
      phase: 'ready',
      cause: { code: 'timeout' },
      cleanup: [],
    });
    expect(log).toEqual(['release while running: false']);
  });

  it('reports the failed command and the release that failed after it', async () => {
    const provider: Resource<Url>['provider'] = {
      ...database().provider,
      acquire: async () => ({
        outputs: { url: 'fake://db' },
        ready: async () => {},
        release: async () => Promise.reject(new Error('still locked')),
      }),
    };
    const db = database({ data: 'new', migrate: record(3), provider });
    await expect(withSession({ db }, async () => {})).rejects.toMatchObject({
      phase: 'ready',
      cause: { code: 'migration_failed' },
      cleanup: [{ phase: 'release', cause: { message: 'still locked' } }],
    });
  });

  it('does not start the command after a preparation that blocked past the bound', async () => {
    const blocking = {
      ...isolation,
      templateUrl: () => 'fake://template',
      prepare: async (outputs: Readonly<Record<string, string>>) => {
        const until = performance.now() + 120;
        while (performance.now() < until);
        return isolation.prepare(outputs);
      },
    };
    const db = database({ isolation: blocking, migrate: record() });
    const t = tinfra.bind('db', db, { isolate: 'test', startupTimeoutMs: 100 });
    await expect(t.start({ needs: ['db'] })).rejects.toMatchObject({ cause: { code: 'timeout' } });
    expect(await runs()).toEqual([]);
    expect(log).toEqual(['acquire db', 'drop template', 'release db']);
  });
});
