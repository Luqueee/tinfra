import { assert, describe, expect, it } from 'vitest';
import type {
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../../../../src/runtime/resources/containers';
import { ResourceError, withSession } from '../../../../src/runtime/execution';
import { container, external } from '../../../../src/runtime/resources/providers';
import { ref } from '../../../../src/runtime/resources';

async function failure(run: Promise<unknown>): Promise<ResourceError> {
  try {
    await run;
  } catch (error) {
    if (error instanceof ResourceError) return error;
    throw error;
  }
  throw new Error('Expected the session to fail');
}

const never = new Promise<never>(() => {});

interface Fake {
  readonly runtime: ContainerRuntime;
  readonly specs: ContainerSpec[];
  readonly removed: string[];
}

function fake(options: { published?: Record<number, number>; exits?: number[] } = {}): Fake {
  const specs: ContainerSpec[] = [];
  const removed: string[] = [];
  const exits = [...(options.exits ?? [0])];
  const runtime: ContainerRuntime = {
    async run(spec) {
      specs.push(spec);
      const running: RunningContainer = {
        id: `c${specs.length}`,
        host: '127.0.0.1',
        ports: options.published ?? { 5432: 49152 },
        async exec() {
          return {
            exitCode: exits.length > 1 ? (exits.shift() ?? 0) : (exits[0] ?? 0),
            stdout: '',
          };
        },
        logs: async () => '',
        async remove() {
          removed.push(running.id);
        },
      };
      return running;
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  return { runtime, specs, removed };
}

const db = () =>
  container({
    image: 'postgres:17',
    port: 5432,
    env: { POSTGRES_PASSWORD: 'secret' },
    ready: { type: 'exec', command: ['pg_isready'], timeoutMs: 2000 },
    expose: { url: ({ host, port }) => `postgres://${host}:${port}/app` },
  });

describe('container', () => {
  it('publishes the port, exposes derived outputs and removes the container afterwards', async () => {
    const { runtime, specs, removed } = fake();
    const outputs = await withSession({ db: db() }, async (session) => session.outputs.db, {
      capabilities: { containers: runtime },
    });
    expect(outputs).toEqual({
      host: '127.0.0.1',
      port: '49152',
      address: '127.0.0.1:49152',
      url: 'postgres://127.0.0.1:49152/app',
    });
    expect(specs[0]).toMatchObject({
      image: 'postgres:17',
      ports: [5432],
      env: { POSTGRES_PASSWORD: 'secret' },
    });
    expect(Object.keys(specs[0]?.labels ?? {})).toEqual([
      'tinfra.session',
      'tinfra.resource',
      'tinfra.owner',
    ]);
    expect(removed).toEqual(['c1']);
  });

  it('passes a pinned host port and requires a container port', async () => {
    expect(() => container({ image: 'x', hostPort: 12345 })).toThrow('hostPort requires port');
    const { runtime, specs } = fake();
    const resource = container({
      image: 'x',
      port: 5432,
      hostPort: 12345,
      ready: { type: 'exec', command: ['true'] },
    });
    await withSession({ resource }, async () => {}, { capabilities: { containers: runtime } });
    expect(specs[0]?.hostPorts).toEqual({ 5432: 12345 });
  });

  it('feeds outputs of other resources into its environment', async () => {
    const { runtime, specs } = fake();
    const password = external({ value: 'from-vault' });
    const worker = container({
      image: 'worker',
      env: { PASSWORD: ref(password, 'value') },
      ready: { type: 'exec', command: ['true'] },
    });
    await withSession({ password, worker }, async () => {}, {
      capabilities: { containers: runtime },
    });
    expect(specs[0]?.env).toEqual({ PASSWORD: 'from-vault' });
  });

  it('says what is missing when no container platform was provided', async () => {
    const error = await failure(withSession({ db: db() }, async () => {}));
    expect(error.phase).toBe('acquire');
    expect(String(error.cause)).toContain('capabilities.containers');
  });

  it('retries the readiness command until it succeeds', async () => {
    const { runtime } = fake({ exits: [1, 0] });
    await withSession({ db: db() }, async () => {}, { capabilities: { containers: runtime } });
  });

  it('reports the last readiness result and still removes the container', async () => {
    const { runtime, removed } = fake({ exits: [3] });
    const slow = container({
      image: 'x',
      ready: { type: 'exec', command: ['false'], timeoutMs: 300 },
    });
    const error = await failure(
      withSession({ slow }, async () => {}, { capabilities: { containers: runtime } }),
    );
    expect(String(error.cause)).toContain('exec false exited 3');
    expect(removed).toEqual(['c1']);
  });

  it('removes a container whose port was not published', async () => {
    const { runtime, removed } = fake({ published: {} });
    const error = await failure(
      withSession({ db: db() }, async () => {}, { capabilities: { containers: runtime } }),
    );
    expect(String(error.cause)).toContain('did not publish port 5432');
    expect(removed).toEqual(['c1']);
  });

  it('refuses extra outputs that shadow the built-in ones', () => {
    expect(() => container({ image: 'x', port: 1, expose: { port: () => 'y' } })).toThrow(
      'reserved',
    );
  });
});

describe('the removal of a container', () => {
  it('bounds the removal of a container that did not start properly with the project deadline', async () => {
    const { runtime } = fake({ published: {} });
    const hanging: ContainerRuntime = {
      ...runtime,
      run: async (...args) => ({ ...(await runtime.run(...args)), remove: () => never }),
    };
    const error = await failure(
      withSession({ db: db() }, async () => {}, {
        capabilities: { containers: hanging },
        cleanupTimeoutMs: 100,
      }),
    );
    expect(error.phase).toBe('acquire');
    const { cause } = error;
    assert(cause instanceof AggregateError);
    expect(cause.errors).toHaveLength(2);
    expect(String(cause.errors[0])).toContain('did not publish port 5432');
    expect(cause.cause).toBe(cause.errors[0]);
    expect(cause.errors[1]).toMatchObject({
      code: 'timeout',
      message: 'The container of "db" was not released within 100 ms',
    });
  });

  it('asks the engine to remove the container even when the deadline is already over', async () => {
    const { runtime } = fake();
    const aborted: boolean[] = [];
    const recording: ContainerRuntime = {
      ...runtime,
      run: async (...args) => ({
        ...(await runtime.run(...args)),
        remove: async ({ signal }) => void aborted.push(signal.aborted),
      }),
    };
    const lease = await db().provider.acquire(
      undefined,
      {},
      {
        id: 'db',
        session: 's',
        signal: new AbortController().signal,
        capabilities: { containers: recording },
        report: () => {},
      },
    );
    await lease.release({ signal: AbortSignal.abort() });
    expect(aborted).toEqual([false]);
  });
});
