import { expect, it } from 'vitest';
import { drivers } from '../../../../../src/runtime';
import type { IsolatingSpec } from '../../../../../src/runtime/databases/relational/spec/model';

const server = 'fake://user:secret@host/app';
const context = { session: 'aaaa-bbbb-cccc-dddd', signal: new AbortController().signal };
const prefix = 'tinfra_aaaabbbbccccdddd_';

/** A technology that keeps its databases in a set and records what it was asked to do. */
function technology(options: { unsupported?: string } = {}) {
  const databases = new Set<string>(['app', 'tinfra_other_session_x']);
  const log = { connects: [] as string[], closes: 0, calls: [] as string[] };
  const spec: IsolatingSpec<null> = {
    name: 'fake',
    dialect: { quote: (n) => n, placeholder: () => '?' },
    connect: async (outputs) => {
      log.connects.push(outputs['url'] ?? '');
      return null;
    },
    close: async () => {
      log.closes += 1;
    },
    query: async () => [],
    catalog: async () => ({}),
    isolation: {
      adminUrl: (url) => `${url.slice(0, url.lastIndexOf('/'))}/admin`,
      databaseUrl: (url, name) => `${url.slice(0, url.lastIndexOf('/'))}/${name}`,
      check: async () => {
        if (options.unsupported) throw new Error(options.unsupported);
      },
      createTemplate: async (_a, name) => {
        log.calls.push(`create ${name}`);
        databases.add(name);
      },
      copy: async (_a, from, to) => {
        log.calls.push(`copy ${from} ${to}`);
        databases.add(to);
      },
      drop: async (_a, name) => {
        log.calls.push(`drop ${name}`);
        databases.delete(name);
      },
      list: async (_a, p) => [...databases].filter((name) => name.startsWith(p)).toSorted(),
    },
  };
  return { spec, databases, log };
}

it('prepares one template, copies it per fork and drops only its own databases when released', async () => {
  const { spec, databases, log } = technology();
  const isolation = drivers.relationalIsolation(spec);
  const prepared = await isolation.prepare({ url: server }, context);
  expect(prepared.outputs).toEqual({ url: server, template: `${prefix}template` });
  const copy = await isolation.fork(prepared.outputs, { scope: 'test', signal: context.signal });
  expect(copy.outputs['url']).toMatch(/\/tinfra_aaaabbbbccccdddd_[0-9a-f]{12}$/);
  expect(copy.outputs).not.toHaveProperty('template');
  expect(await prepared.kept?.()).toEqual([copy.outputs['url']]);
  await prepared.release({ signal: context.signal });
  expect([...databases]).toEqual(['app', 'tinfra_other_session_x']);
  expect(log.connects.every((url) => url.endsWith('/admin'))).toBe(true);
  expect(log.closes).toBe(log.connects.length);
});

it('drops the half-built template and reports migration_failed when the migration fails', async () => {
  const { spec, databases } = technology();
  const failing = drivers.relationalIsolation(spec, [process.execPath, '-e', 'process.exit(2)']);
  await expect(failing.prepare({ url: server }, context)).rejects.toMatchObject({
    code: 'migration_failed',
  });
  expect(databases.has(`${prefix}template`)).toBe(false);
});

it('runs the migration against the template, never against the shared database', async () => {
  const { spec } = technology();
  const command = [
    process.execPath,
    '-e',
    `process.exit(new URL(process.env.DATABASE_URL).pathname === '/${prefix}template' ? 0 : 3)`,
  ];
  await expect(
    drivers.relationalIsolation(spec, command).prepare({ url: server }, context),
  ).resolves.toBeDefined();
});

it('creates nothing when the technology refuses the server, and never leaks the URL', async () => {
  const { spec, log } = technology({ unsupported: 'needs version 13' });
  const error = await drivers
    .relationalIsolation(spec)
    .prepare({ url: server }, context)
    .catch((cause: unknown) => cause);
  expect(String(error)).toContain('needs version 13');
  expect(String(error)).not.toContain('secret');
  expect(log.calls.filter((call) => call.startsWith('create'))).toEqual([]);
});

it('asks the host to prepare when there is no template or no url', async () => {
  const { spec } = technology();
  const isolation = drivers.relationalIsolation(spec);
  await expect(
    isolation.fork({ url: server }, { scope: 'test', signal: context.signal }),
  ).rejects.toMatchObject({ code: 'missing_output' });
  await expect(isolation.prepare({}, context)).rejects.toMatchObject({ code: 'missing_output' });
});

it('removes its databases also when the removal starts after the deadline', async () => {
  const { spec, databases } = technology();
  const isolation = drivers.relationalIsolation(spec);
  const prepared = await isolation.prepare({ url: server }, context);
  const copy = await isolation.fork(prepared.outputs, { scope: 'test', signal: context.signal });
  await copy.release({ signal: AbortSignal.abort() });
  expect(databases.size).toBe(3);
  await prepared.release({ signal: AbortSignal.abort() });
  expect([...databases]).toEqual(['app', 'tinfra_other_session_x']);
});
