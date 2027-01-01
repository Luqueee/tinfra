import { defineKeyValueDriver } from '../../../src/runtime/databases';
import type { KeyValueClient } from '../../../src/runtime/databases';
import { expect, it } from 'vitest';
import { checkResourceSpec, defineContainerResource } from '../../../src/infrastructure/resources';

const spec = {
  name: 'fake',
  connect: async () => null,
  close: async () => {},
  get: async () => undefined,
  set: async () => {},
  delete: async () => false,
  exists: async () => false,
  scan: async () => [],
  ttl: async () => -2,
};
const driver = defineKeyValueDriver(spec);
const base = {
  name: 'probe',
  defaultImage: 'probe:1',
  defaultPort: 1234,
  protocol: 'probe',
  build: (_options: unknown, port: number) => ({
    ready: { type: 'exec' as const, command: ['ping', String(port)] },
    expose: { url: () => 'probe://x' },
  }),
};

function isClient(value: unknown): value is KeyValueClient {
  return typeof value === 'object' && value !== null && 'get' in value;
}

function asClient(value: unknown) {
  if (!isClient(value)) throw new Error('No key-value client');
  return value;
}

it('offers a key-value client only when the spec has a key-value driver', () => {
  expect(defineContainerResource(base)()).not.toHaveProperty('dataClient');
  expect(defineContainerResource({ ...base, keyValueDriver: driver })()).toHaveProperty(
    'dataClient',
  );
});

it('opens no connection until the client of a test is used, and only one', async () => {
  let opened = 0;
  const counting = defineKeyValueDriver({
    ...spec,
    name: 'counting',
    connect: async () => void (opened += 1),
    close: async () => void (opened -= 1),
  });
  const cache = defineContainerResource({ ...base, keyValueDriver: counting })();
  const { signal } = new AbortController();

  const open = async () => asClient(await cache.dataClient({ url: 'probe://x' }, { signal }));

  const unused = await open();
  await unused[Symbol.asyncDispose]();
  expect(opened).toBe(0);

  const used = await open();
  expect(opened).toBe(0);
  await Promise.all([used.get('a'), used.get('b')]);
  expect(opened).toBe(1);
  await used[Symbol.asyncDispose]();
  expect(opened).toBe(0);
});

it('releases a connection that arrives while its client is being disposed', async () => {
  let dial: (() => void) | undefined;
  const dialled = new Promise<void>((resolve) => {
    dial = resolve;
  });
  let answer: ((connection: null) => void) | undefined;
  const connection = new Promise<null>((resolve) => {
    answer = resolve;
  });
  const order: string[] = [];
  const slow = defineKeyValueDriver({
    ...spec,
    name: 'slow',
    connect: () => {
      dial?.();
      return connection;
    },
    close: async () => void order.push('closed'),
  });
  const cache = defineContainerResource({ ...base, keyValueDriver: slow })();
  const { signal } = new AbortController();
  const client = asClient(await cache.dataClient({ url: 'probe://x' }, { signal }));

  const read = client.get('a').catch((error: Error) => error.message);
  await dialled;
  const disposed = client[Symbol.asyncDispose]().then(() => order.push('disposed'));
  answer?.(null);
  await disposed;

  expect(await read).toBe('The key-value client is closed');
  expect(order).toEqual(['closed', 'disposed']);
});

it('does not combine a relational and a key-value driver', () => {
  expect(
    checkResourceSpec({
      ...base,
      keyValueDriver: driver,
      relationalDriver: { connect: async () => Promise.reject(new Error('unused')) },
    }),
  ).toContain('A spec offers either relationalDriver or keyValueDriver, not both');
});
