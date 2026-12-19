import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workspaces as hostWorkspaces } from '../../../src';
import type { WorkspaceHttpOptions } from '../../../src';

const spec = { imageId: 'image', argv: ['/server'], guestTcpPort: 8080 };
const endpoint = { url: 'http://127.0.0.1:4321' };
const signal = () => new AbortController().signal;
const anySignal: unknown = expect.any(AbortSignal);

function noop(_reason: unknown): void {}

function only<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('Missing item');
  return item;
}

function deferred<T>() {
  let reject: (reason: unknown) => void = noop;
  const promise = new Promise<T>((_resolve, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

function workspace() {
  return {
    id: 'sdk-owned-id',
    failed: deferred<never>().promise,
    ready: vi.fn(async (_options?: { signal?: AbortSignal }) => endpoint),
    release: vi.fn(async () => {}),
  };
}

function fixture(options: WorkspaceHttpOptions = {}) {
  const workspaces = [workspace(), workspace()];
  const client = {
    acquire: vi.fn(
      async (
        _workspace: {
          imageId: string;
          argv: readonly string[];
          guestTcpPort: number;
          env?: Readonly<Record<string, string>>;
        },
        _options?: { signal?: AbortSignal },
      ) => {
        const next = workspaces.shift();
        if (!next) throw new Error('Unexpected acquisition');
        return next;
      },
    ),
    close: vi.fn(async () => {}),
  };
  const connect = vi.fn(async () => client);
  const resource = hostWorkspaces({ kind: 'fake', connect })(spec, options);
  const acquire = (session = 'session', abortSignal = signal()) =>
    resource.provider.acquire(
      resource.config,
      {},
      { id: 'api', session, signal: abortSignal, capabilities: {}, report() {} },
    );
  return { client, connect, resource, acquire, workspaces: [...workspaces] };
}

function containsError(error: unknown, target: Error): boolean {
  if (error === target) return true;
  if (
    error instanceof AggregateError &&
    error.errors.some((item: unknown) => containsError(item, target))
  )
    return true;
  return error instanceof Error && error.cause !== undefined && containsError(error.cause, target);
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('Unexpected HTTP probe');
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('connects lazily and shares one client between concurrent bindings', async () => {
  const { connect, client, acquire, workspaces } = fixture();
  expect(connect).not.toHaveBeenCalled();
  const [first, second] = await Promise.all([acquire(), acquire()]);
  expect(connect).toHaveBeenCalledTimes(1);
  expect(client.acquire).toHaveBeenCalledTimes(2);
  expect(client.acquire).toHaveBeenCalledWith(spec, expect.objectContaining({ signal: anySignal }));
  await first.release({ signal: signal() });
  await first.release({ signal: signal() });
  expect(workspaces[0]?.release).toHaveBeenCalledTimes(1);
  expect(workspaces[1]?.release).not.toHaveBeenCalled();
  expect(client.close).not.toHaveBeenCalled();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 200 })),
  );
  await second.ready({ signal: signal() });
  expect(second.outputs.url).toBe('http://127.0.0.1:4321');
  await second.release({ signal: signal() });
  expect(workspaces[1]?.release).toHaveBeenCalledTimes(1);
  expect(client.close).toHaveBeenCalledTimes(1);
});

it('connects separately for different sessions', async () => {
  const { connect, acquire } = fixture();
  const [first, second] = await Promise.all([acquire('one'), acquire('two')]);
  expect(connect).toHaveBeenCalledTimes(2);
  await first.release({ signal: signal() });
  await second.release({ signal: signal() });
});

it('does not connect for an already cancelled acquisition', async () => {
  const { connect, acquire } = fixture();
  const abort = new AbortController();
  const reason = new Error('cancelled');
  abort.abort(reason);
  await expect(acquire('session', abort.signal)).rejects.toBe(reason);
  expect(connect).not.toHaveBeenCalled();
});

it('passes cancellation to the SDK during acquisition and closes the client', async () => {
  const { client, acquire } = fixture();
  client.acquire.mockImplementation((_workspace, options) => {
    const { promise, reject } = deferred<never>();
    options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), {
      once: true,
    });
    return promise;
  });
  const abort = new AbortController();
  const reason = new Error('cancelled during acquisition');
  const pending = acquire('session', abort.signal);
  await vi.waitFor(() => expect(client.acquire).toHaveBeenCalledOnce());
  const sdkSignal = client.acquire.mock.calls[0]?.[1]?.signal;
  expect(sdkSignal).toBeDefined();
  abort.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(sdkSignal?.aborted).toBe(true);
  expect(client.close).toHaveBeenCalledOnce();
});

it('does not publish redirects and publishes only after a successful HTTP probe', async () => {
  vi.useFakeTimers();
  const { acquire, workspaces } = fixture({ readyPath: '/health' });
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce({ status: 302 })
    .mockResolvedValue({ status: 204 });
  vi.stubGlobal('fetch', fetchMock);
  const lease = await acquire();
  const readySignal = signal();
  const ready = lease.ready({ signal: readySignal });
  await vi.advanceTimersByTimeAsync(0);
  expect(workspaces[0]?.ready).toHaveBeenCalledWith(expect.objectContaining({ signal: anySignal }));
  expect(fetchMock).toHaveBeenCalledWith(
    'http://127.0.0.1:4321/health',
    expect.objectContaining({ redirect: 'manual' }),
  );
  expect(lease.outputs.url).toBe('');
  await vi.advanceTimersByTimeAsync(2_000);
  await ready;
  expect(lease.outputs.url).toBe('http://127.0.0.1:4321');
  await lease.release({ signal: signal() });
});

it('propagates the SDK workspace failure', async () => {
  const { acquire, workspaces } = fixture();
  const failure = new Error('workspace failed');
  const failed = deferred<never>();
  only(workspaces).failed = failed.promise;
  const lease = await acquire();
  const observed = expect(lease.failed).rejects.toBe(failure);
  failed.reject(failure);
  await observed;
  await lease.release({ signal: signal() });
});

it('stops readiness when the SDK reports a workspace failure', async () => {
  const { acquire, workspaces } = fixture();
  const failed = deferred<never>();
  only(workspaces).failed = failed.promise;
  only(workspaces).ready.mockReturnValue(deferred<typeof endpoint>().promise);
  const lease = await acquire();
  const failure = new Error('workspace exited');
  const ready = expect(lease.ready({ signal: signal() })).rejects.toBe(failure);
  failed.reject(failure);
  await ready;
  expect(lease.outputs.url).toBe('');
  await lease.release({ signal: signal() });
});

it('surfaces both acquisition and client close failures', async () => {
  const { client, acquire } = fixture();
  const primary = new Error('acquire failed');
  const cleanup = new Error('close failed');
  client.acquire.mockRejectedValue(primary);
  client.close.mockRejectedValue(cleanup);
  const error: unknown = await acquire().catch((cause: unknown) => cause);
  expect(containsError(error, primary)).toBe(true);
  expect(containsError(error, cleanup)).toBe(true);
});

it('surfaces both workspace release and client close failures', async () => {
  const { client, acquire, workspaces } = fixture();
  const lease = await acquire();
  const releaseFailure = new Error('release failed');
  const closeFailure = new Error('close failed');
  only(workspaces).release.mockRejectedValue(releaseFailure);
  client.close.mockRejectedValue(closeFailure);
  const error: unknown = await lease.release({ signal: signal() }).catch((cause: unknown) => cause);
  expect(containsError(error, releaseFailure)).toBe(true);
  expect(containsError(error, closeFailure)).toBe(true);
});

it('does not publish readiness if cancelled while closing the response body', async () => {
  const { acquire } = fixture();
  const abort = new AbortController();
  const reason = new Error('cancelled during probe');
  const cancel = vi.fn(async () => abort.abort(reason));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 200, body: { cancel } })),
  );
  const lease = await acquire();
  await expect(lease.ready({ signal: abort.signal })).rejects.toBe(reason);
  expect(cancel).toHaveBeenCalled();
  expect(lease.outputs.url).toBe('');
  await lease.release({ signal: signal() });
});

it('publishes the https endpoint of a remote workspace', async () => {
  const { acquire, workspaces } = fixture({ readyPath: '/health' });
  only(workspaces).ready.mockResolvedValue({ url: 'https://sandbox.example.dev' });
  const fetchMock = vi.fn(async () => ({ status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const lease = await acquire();
  await lease.ready({ signal: signal() });
  expect(fetchMock).toHaveBeenCalledWith(
    'https://sandbox.example.dev/health',
    expect.objectContaining({ redirect: 'manual' }),
  );
  expect(lease.outputs.url).toBe('https://sandbox.example.dev');
  await lease.release({ signal: signal() });
});

it.each([
  'http://sandbox.example.dev',
  'https://user:secret@sandbox.example.dev',
  'https://sandbox.example.dev/app',
  'https://sandbox.example.dev/?token=secret',
  'ftp://sandbox.example.dev',
  'secret not a url',
])('refuses the endpoint %s without probing or leaking it', async (url) => {
  const { acquire, workspaces } = fixture();
  only(workspaces).ready.mockResolvedValue({ url });
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const lease = await acquire();
  const error: unknown = await lease.ready({ signal: signal() }).catch((cause: unknown) => cause);
  expect(error).toEqual(new Error('Workspace returned an invalid endpoint'));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(lease.outputs.url).toBe('');
  await lease.release({ signal: signal() });
});

it('works with a runtime that cannot report a later failure', async () => {
  const { acquire, workspaces } = fixture();
  const instance = only(workspaces);
  Reflect.deleteProperty(instance, 'failed');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 200 })),
  );
  const lease = await acquire();
  expect(lease.failed).toBeUndefined();
  await lease.ready({ signal: signal() });
  expect(lease.outputs.url).toBe('http://127.0.0.1:4321');
  await lease.release({ signal: signal() });
});
