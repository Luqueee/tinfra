import { randomUUID } from 'node:crypto';
import { connect, createServer, type Server } from 'node:net';
import { Effect, Result, Schedule } from 'effect';
import { buildCheck } from './build';
import { abortCheck, hostNetworkCheck, hostOptionsCheck, neverPullCheck } from './checks';
import { observationCheck } from './observation';
import type {
  ContainerConformanceCheck,
  ContainerConformanceOptions,
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../model';
import { stopCheck } from './stop';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function connectOnce(host: string, port: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const socket = connect({ host, port });
    socket.setTimeout(1000, () => socket.destroy(new Error('Connection timed out')));
    socket.once('connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('error', reject);
  });
}

function reachable(host: string, port: number) {
  let last: unknown;
  return Effect.tryPromise({
    try: () => connectOnce(host, port),
    catch: (error) => {
      last = error;
      return error;
    },
  }).pipe(
    Effect.retry(Schedule.spaced(100)),
    Effect.timeoutOrElse({ duration: 10_000, orElse: () => Effect.fail(last) }),
  );
}

function withContainer<A>(
  runtime: ContainerRuntime,
  spec: ContainerSpec,
  use: (container: RunningContainer, signal: AbortSignal) => Effect.Effect<A, unknown>,
  twice = false,
) {
  const signal = new AbortController().signal;
  let cleanup: { error: unknown } | undefined;
  const program = Effect.scoped(
    Effect.gen(function* () {
      const container = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: () => runtime.run(spec, { signal }), catch: (error) => error }),
        (running) =>
          Effect.tryPromise({
            try: async () => {
              await running.remove({ signal });
              if (twice) await running.remove({ signal });
            },
            catch: (error) => error,
          }).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                cleanup = { error };
              }),
            ),
          ),
      );
      return yield* use(container, signal);
    }),
  );
  return Effect.gen(function* () {
    const outcome = yield* Effect.result(program);
    if (cleanup) return yield* Effect.fail(cleanup.error);
    if (Result.isFailure(outcome)) return yield* Effect.fail(outcome.failure);
    return outcome.success;
  });
}

function listedWithValue(
  runtime: ContainerRuntime,
  label: { readonly key: string; readonly value: string },
  container: string,
) {
  return Effect.gen(function* () {
    const labelled = yield* Effect.tryPromise({
      try: () => runtime.list(label.key),
      catch: (error) => error,
    });
    if (!labelled.some(({ id, value }) => id === container && value === label.value))
      yield* Effect.fail(new Error('Container was not listed with its label value'));
  });
}

/** Removing a container that is already gone is not an error. */
function removeAgain(runtime: ContainerRuntime, id: string) {
  return Effect.tryPromise({
    try: () => runtime.removeAll([id], { signal: AbortSignal.timeout(30_000) }),
    catch: (error) => error,
  });
}

/** As the first process of its container, the server ignores the stop signal: no grace. */
function serving(image: string, labels: Record<string, string>): ContainerSpec {
  const command = ['httpd', '-f', '-p', '8080'];
  return { image, labels, ports: [8080], command, stopTimeoutMs: 0 };
}

function lifecycleCheck(runtime: ContainerRuntime, image: string): ContainerConformanceCheck {
  return {
    name: 'ports, labels, exec and idempotent removal',
    async run() {
      const label = { key: 'tinfra.conformance', value: randomUUID() };
      const spec = serving(image, { [label.key]: label.value });
      const program = Effect.gen(function* () {
        const id = yield* withContainer(
          runtime,
          spec,
          (container, signal) =>
            Effect.gen(function* () {
              const port = container.ports[8080];
              if (port === undefined || port <= 0 || port === 8080)
                return yield* Effect.fail(new Error('Expected a random host port'));
              yield* reachable(container.host, port);
              const listed = yield* Effect.tryPromise({
                try: () => runtime.listByLabel(label),
                catch: (error) => error,
              });
              if (!listed.includes(container.id))
                return yield* Effect.fail(new Error('Container label was not applied'));
              yield* listedWithValue(runtime, label, container.id);
              const result = yield* Effect.tryPromise({
                try: () => container.exec(['sh', '-c', 'printf conformance; exit 7'], { signal }),
                catch: (error) => error,
              });
              if (result.exitCode !== 7 || result.stdout !== 'conformance')
                return yield* Effect.fail(new Error('Exec did not return stdout and exit code'));
              return container.id;
            }),
          true,
        );
        const listed = yield* Effect.tryPromise({
          try: () => runtime.listByLabel(label),
          catch: (error) => error,
        });
        if (listed.includes(id)) yield* Effect.fail(new Error('Container was not removed'));
        yield* removeAgain(runtime, id);
      });
      const outcome = await Effect.runPromise(Effect.result(program));
      if (Result.isFailure(outcome)) throw outcome.failure;
    },
  };
}

function freePort() {
  let cleanup: { error: unknown } | undefined;
  const program = Effect.scoped(
    Effect.gen(function* () {
      const listener = yield* Effect.acquireRelease(
        Effect.callback<Server, Error>((resume) => {
          const server = createServer();
          server.once('error', (error) => resume(Effect.fail(error)));
          server.listen(0, '127.0.0.1', () => resume(Effect.succeed(server)));
        }),
        (server) =>
          Effect.callback<void, Error>((resume) => {
            server.close((error) => resume(error ? Effect.fail(error) : Effect.void));
          }).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                cleanup = { error };
              }),
            ),
          ),
      );
      const address = listener.address();
      if (!address || typeof address === 'string')
        return yield* Effect.fail(new Error('No free TCP port'));
      return address.port;
    }),
  );
  return Effect.gen(function* () {
    const outcome = yield* Effect.result(program);
    if (cleanup) return yield* Effect.fail(cleanup.error);
    if (Result.isFailure(outcome)) return yield* Effect.fail(outcome.failure);
    return outcome.success;
  });
}

function pinnedCheck(runtime: ContainerRuntime, image: string): ContainerConformanceCheck {
  return {
    name: 'pinned host port',
    async run() {
      const program = Effect.gen(function* () {
        const port = yield* freePort();
        yield* withContainer(
          runtime,
          {
            image,
            labels: {},
            ports: [8080],
            hostPorts: { 8080: port },
            command: ['sleep', '60'],
            stopTimeoutMs: 0,
          },
          (container) =>
            Effect.try({
              try: () =>
                assert(container.ports[8080] === port, `Expected pinned host port ${port}`),
              catch: (error) => error,
            }),
        );
      });
      const outcome = await Effect.runPromise(Effect.result(program));
      if (Result.isFailure(outcome)) throw outcome.failure;
    },
  };
}

/**
 * The checks every {@link ContainerRuntime} must pass: labels, random and pinned ports, exec,
 * idempotent removal, leaving nothing behind when a run is aborted, binds, anonymous volumes,
 * capabilities, the host network, a graceful stop that an aborted signal cuts short, early output
 * with, for a runtime that has `inspect`, the running state and image health, and, given
 * `restart`, that logs since the last start leave the earlier run out.
 *
 * @param runtime - The runtime under test.
 * @param options - The image to run.
 * @returns Checks to run one by one from your test runner; they need a real platform.
 * @remarks Pinned ports can collide across sessions; the default random port avoids this.
 * @example
 * ```ts
 * for (const check of conformance.container(docker())) it(check.name, () => check.run());
 * ```
 */
export function runContainerConformance(
  runtime: ContainerRuntime,
  options: ContainerConformanceOptions = {},
): readonly ContainerConformanceCheck[] {
  const image = options.image ?? 'busybox:1.36';
  return [
    lifecycleCheck(runtime, image),
    abortCheck(runtime, image),
    pinnedCheck(runtime, image),
    neverPullCheck(runtime),
    buildCheck(runtime, image),
    hostOptionsCheck(runtime, image),
    hostNetworkCheck(runtime, image),
    stopCheck(runtime, image),
    observationCheck(runtime, image, options.restart),
  ];
}
