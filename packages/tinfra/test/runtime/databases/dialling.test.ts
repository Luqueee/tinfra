import { ok } from 'node:assert/strict';
import { describe, expect, it } from 'vitest';
import { documentClientWith } from '../../../src/runtime/databases/documents/collections';
import { onDemandKeyValueClient } from '../../../src/runtime/databases/keyvalue/client';
import { onDemand } from '../../../src/runtime/databases/relational/open';
import { relationalClientWith } from '../../../src/runtime/databases/relational/tables';
import { memoryCollections } from './documents/memory-collections';
import { memoryKeyValueDriver } from './keyvalue/memory-driver';
import { memoryDriver } from './relational/memory-driver';
import { misuse } from './support';

const schema = {
  items: { columns: { id: { type: 'number', nullable: false } }, primaryKey: ['id'] },
} as const;

const signal = () => new AbortController().signal;

/** The driver behind a server that refuses connections until it recovers. */
function behindServer<D extends { connect: (...args: never[]) => Promise<unknown> }>(driver: D) {
  const server = { up: false, dials: 0 };
  const connect = (...args: Parameters<D['connect']>) => {
    server.dials += 1;
    return server.up ? driver.connect(...args) : Promise.reject(new Error('connection refused'));
  };
  return { server, driver: { ...driver, connect } };
}

interface Family {
  readonly open: () => Promise<{
    readonly client: unknown;
    readonly server: { up: boolean; dials: number };
  }>;
  /** One operation of the client that reaches the server. */
  readonly use: readonly [string, ...unknown[]];
}

const families: [string, Family][] = [
  [
    'relational',
    {
      async open() {
        const { driver, server } = behindServer(memoryDriver(schema, {}).driver);
        const options = { schema, signal: signal() };
        return { client: await relationalClientWith(onDemand, driver, {}, options), server };
      },
      use: ['count', 'items'],
    },
  ],
  [
    'document',
    {
      async open() {
        const { driver, server } = behindServer(memoryCollections(true, true).driver);
        const options = { database: 'app', signal: signal() };
        return { client: await documentClientWith(onDemand, driver, {}, options), server };
      },
      use: ['count', 'things'],
    },
  ],
  [
    'key-value',
    {
      async open() {
        const { driver, server } = behindServer(memoryKeyValueDriver().driver);
        return {
          client: await onDemandKeyValueClient(driver, {}, { signal: signal() }),
          server,
        };
      },
      use: ['get', 'key'],
    },
  ],
];

const isClient = (value: unknown): value is AsyncDisposable & object =>
  typeof value === 'object' && value !== null && Symbol.asyncDispose in value;

describe.each(families)('a %s client whose first connection is refused', (_name, family) => {
  const opened = async () => {
    const { client, server } = await family.open();
    ok(isClient(client), 'Not a client');
    const [operation, ...args] = family.use;
    const use = () => Promise.resolve(misuse(client, operation, ...args));
    return { client, server, use };
  };

  it('dials again at the next call, once the server recovers', async () => {
    const { client, server, use } = await opened();
    await using _ = client;
    await expect(use()).rejects.toThrow('connection refused');
    server.up = true;
    await use();
    await use();
    expect(server.dials).toBe(2);
  });

  it('shares one refused attempt between the calls that wait for it', async () => {
    const { client, server, use } = await opened();
    await using _ = client;
    const both = await Promise.allSettled([use(), use()]);
    expect(both.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    expect(server.dials).toBe(1);
  });

  it('closes, and never dials afterwards', async () => {
    const { client, server, use } = await opened();
    await expect(use()).rejects.toThrow('connection refused');
    await client[Symbol.asyncDispose]();
    server.up = true;
    await expect(use()).rejects.toThrow('closed');
    expect(server.dials).toBe(1);
  });
});
