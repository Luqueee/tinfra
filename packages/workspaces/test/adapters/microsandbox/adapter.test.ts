import { connect } from 'node:net';
import { beforeEach, expect, it, vi } from 'vitest';
import { microsandbox, runWorkspaceRuntimeConformance } from '../../../src';

// A function declaration, so the hoisted stand-in below can use it.
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** A stand-in for the SDK: it records its calls and plays a host with a registry of microVMs. */
const host = vi.hoisted(() => {
  const state = {
    vms: new Map<string, { stop(): void }>(),
    configs: [] as Record<string, unknown>[],
    createError: undefined as Error | undefined,
    hangCreation: false,
    destroyError: undefined as Error | undefined,
    destroyOptions: [] as unknown[],
    serviceExit: undefined as ((cause?: Error) => void) | undefined,
  };
  const sandbox = (name: string) => {
    const stopped = deferred<{ status: string }>();
    const service = deferred<{ code: number }>();
    state.vms.set(name, { stop: () => stopped.resolve({ status: 'stopped' }) });
    state.serviceExit = (cause) => (cause ? service.reject(cause) : service.resolve({ code: 0 }));
    return {
      name,
      execDefaultStream: async () => ({ wait: () => service.promise }),
      waitUntilStopped: () => stopped.promise,
      async destroy(options: unknown) {
        state.destroyOptions.push(options);
        if (state.destroyError) throw state.destroyError;
        state.vms.get(name)?.stop();
        state.vms.delete(name);
      },
    };
  };
  const builder = (name: string) => {
    const config: Record<string, unknown> = { name };
    const chain = new Proxy(
      {},
      {
        get: (_, method: string) => {
          if (method === 'createWithProgress')
            return async () => {
              state.configs.push(config);
              const abort = deferred<never>();
              return {
                cancel: () => abort.reject(new Error('creation cancelled')),
                async awaitSandbox() {
                  // A cancelled creation leaves its record behind, as a half-created VM would.
                  state.vms.set(name, { stop() {} });
                  if (state.hangCreation) await abort.promise;
                  if (state.createError) throw state.createError;
                  return sandbox(name);
                },
              };
            };
          return (...args: unknown[]) => {
            config[method] = args;
            return chain;
          };
        },
      },
    );
    return chain;
  };
  const Sandbox = {
    builder,
    async get(name: string) {
      if (!state.vms.has(name))
        throw Object.assign(new Error('not found'), { code: 'sandboxNotFound' });
      return { destroy: (options: unknown) => sandbox(name).destroy(options) };
    },
  };
  return { state, Sandbox };
});
vi.mock('microsandbox', () => ({ Sandbox: host.Sandbox }));

const { state } = host;
beforeEach(() => {
  state.vms.clear();
  state.configs.length = 0;
  state.createError = undefined;
  state.hangCreation = false;
  state.destroyError = undefined;
  state.destroyOptions.length = 0;
});

const spec = {
  image: 'busybox:1.36',
  port: 8080,
  command: ['httpd', '-f'],
  env: { GREETING: 'hi' },
  cpus: 2,
  memoryMiB: 512,
};
const signal = () => AbortSignal.timeout(10_000);
const open = () => microsandbox().connect();
const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

it('maps the guest port to a free loopback port and reports it as the endpoint', async () => {
  const instance = await (await open()).acquire(spec, { signal: signal() });
  const { url } = await instance.ready({ signal: signal() });
  const hostPort = Number(new URL(url).port);
  expect(url).toBe(`http://127.0.0.1:${hostPort}`);
  expect(await listening(hostPort)).toBe(false);
  const [config] = state.configs;
  expect(config).toMatchObject({
    image: ['busybox:1.36'],
    portBind: ['127.0.0.1', hostPort, 8080],
    cmd: [['httpd', '-f']],
    envs: [{ GREETING: 'hi' }],
    cpus: [2],
    memory: [512],
  });
  expect(String(config?.['name'])).toMatch(/^tinfra-/);
  await instance.release();
  expect(state.vms.size).toBe(0);
});

it('removes the microVM on release and tolerates a second release', async () => {
  const instance = await (await open()).acquire(spec, { signal: signal() });
  await instance.release();
  await instance.release();
  expect(state.vms.size).toBe(0);
});

it('reports a microVM that stops while the workspace is held', async () => {
  const instance = await (await open()).acquire(spec, { signal: signal() });
  const [name] = state.vms.keys();
  state.vms.get(name ?? '')?.stop();
  await expect(instance.failed).rejects.toThrow(`The microVM "${name}" stopped`);
  await instance.release();
});

it('reports a service that dies while the workspace is held', async () => {
  const instance = await (await open()).acquire(spec, { signal: signal() });
  state.serviceExit?.(new Error('service crashed'));
  await expect(instance.failed).rejects.toThrow('failed while the workspace was held');
  await instance.release();
});

it('fails with the SDK reason when the host cannot run microVMs, leaving nothing behind', async () => {
  state.createError = new Error('hardware virtualization is unavailable');
  await expect((await open()).acquire(spec, { signal: signal() })).rejects.toThrow(
    'hardware virtualization is unavailable',
  );
  expect(state.vms.size).toBe(0);
});

it('removes the half-created microVM when the start is cancelled', async () => {
  state.hangCreation = true;
  const controller = new AbortController();
  const pending = (await open()).acquire(spec, { signal: controller.signal });
  await vi.waitFor(() => expect(state.configs).toHaveLength(1));
  controller.abort();
  await expect(pending).rejects.toThrow('creation cancelled');
  expect(state.vms.size).toBe(0);
});

it('names the microVM when a failed start cannot be cleaned up either', async () => {
  state.createError = new Error('boot failed');
  state.destroyError = new Error('stuck');
  const failure = (await open()).acquire(spec, { signal: signal() });
  await expect(failure).rejects.toBeInstanceOf(AggregateError);
  await expect(failure).rejects.toThrow(/microVM "tinfra-[\w-]+" and to confirm its removal/);
});

it('rejects a release it cannot confirm', async () => {
  const instance = await (await open()).acquire(spec, { signal: signal() });
  state.destroyError = new Error('stuck');
  await expect(instance.release()).rejects.toThrow('stuck');
  state.destroyError = undefined;
  await instance.release();
});

it('bounds the removal by the configured timeout', async () => {
  const instance = await (
    await microsandbox({ removalTimeoutMs: 5 }).connect()
  ).acquire(spec, {
    signal: signal(),
  });
  await instance.release();
  expect(state.destroyOptions).toEqual([{ force: true, timeoutMs: 5 }]);
});

for (const check of runWorkspaceRuntimeConformance(microsandbox(), { spec }))
  it(check.name, () => check.run());
