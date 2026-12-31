import { expect, it } from 'vitest';
import { drivers } from '../../../../../src/runtime';
import type { IsolatingSpec } from '../../../../../src/runtime/databases/relational/spec/model';

const server = 'fake://user:secret@host/app';
const context = { session: 'aaaa-bbbb-cccc-dddd', signal: new AbortController().signal };
/** The names of one preparation: the session and a part of its own. */
const template = /^tinfra_aaaabbbbccccdddd_[0-9a-f]{8}_template$/;

/** A technology that keeps its databases in a set and records what it was asked to do. */
function technology(options: { unsupported?: string; broken?: boolean } = {}) {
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
        if (options.broken) throw new Error('disk full');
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
  const named: unknown = expect.stringMatching(template);
  expect(prepared.outputs).toEqual({ url: server, template: named });
  const copy = await isolation.fork(prepared.outputs, { scope: 'test', signal: context.signal });
  expect(copy.outputs['url']).toMatch(/\/tinfra_aaaabbbbccccdddd_[0-9a-f]{8}_[0-9a-f]{12}$/);
  expect(copy.outputs).not.toHaveProperty('template');
  expect(await prepared.kept?.()).toEqual([copy.outputs['url']]);
  await prepared.release({ signal: context.signal });
  expect([...databases]).toEqual(['app', 'tinfra_other_session_x']);
  expect(log.connects.every((url) => url.endsWith('/admin'))).toBe(true);
  expect(log.closes).toBe(log.connects.length);
});

it('removes a half-built template and reports why it failed', async () => {
  const { spec, databases } = technology({ broken: true });
  await expect(drivers.relationalIsolation(spec).prepare({ url: server }, context)).rejects.toThrow(
    'disk full',
  );
  expect([...databases]).toEqual(['app', 'tinfra_other_session_x']);
});

it('gives the migration the private template, never the shared database or a copy', async () => {
  const { spec } = technology();
  const isolation = drivers.relationalIsolation(spec);
  const [first, second] = await Promise.all([
    isolation.prepare({ url: server }, context),
    isolation.prepare({ url: server }, context),
  ]);
  const url = isolation.templateUrl?.(first.outputs);
  expect(url).toBe(`fake://user:secret@host/${first.outputs['template']}`);
  expect(url).not.toBe(server);
  // Two bindings on one server each have their own, so releasing one leaves the other.
  expect(isolation.templateUrl?.(second.outputs)).not.toBe(url);
  await first.release({ signal: context.signal });
  const copy = await isolation.fork(second.outputs, { scope: 'test', signal: context.signal });
  expect(copy.outputs['url']).toBeDefined();
  expect(() => isolation.templateUrl?.({ url: server })).toThrow('did not prepare');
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
