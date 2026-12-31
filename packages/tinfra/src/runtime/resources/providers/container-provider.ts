import { resolve } from 'node:path';
import { Effect, Result } from 'effect';
import { cleanupDeadline, cleanupTimeoutOf, combineFailures } from '..';
import { currentOwner, formatOwner, ownerLabel, stopSeconds } from '../containers';
import type { ContainerRuntime, ContainerSpec, RunningContainer } from '../containers';
import type { AcquireContext, Lease, Provider } from '..';
import type { Address, ContainerOptions } from './container-options';
import { resolveBinds } from './container-host-options';
import { httpReady, tcpOpen, waitUntil } from './readiness';
import type { Ready } from './readiness';

function lease(
  running: RunningContainer,
  details: { readonly options: ContainerOptions; readonly name: string },
  address: Address | undefined,
  outputs: Record<string, string>,
) {
  const ready: Ready = details.options.ready ?? { type: 'tcp' };
  const attempt = async (signal: AbortSignal) => {
    if (ready.type === 'exec') {
      const result = await running.exec(ready.command, { signal });
      return result.exitCode === 0 || `exec ${ready.command[0] ?? ''} exited ${result.exitCode}`;
    }
    if (!address) return `${ready.type} probe needs a published port`;
    if (ready.type === 'http')
      return httpReady(`http://${address.host}:${address.port}`, ready, signal);
    const result = await tcpOpen(address.host, address.port, signal);
    return result === true ? true : `tcp ${result}`;
  };
  const result: Lease<Record<string, string>> = {
    outputs,
    async ready({ signal }) {
      const program = waitUntil(attempt, {
        what: `"${details.name}"`,
        probe: ready.type,
        timeoutMs: ready?.timeoutMs ?? 30_000,
      });
      const outcome = await Effect.runPromise(Effect.result(program), { signal }).catch(
        (error: unknown) => {
          if (signal.aborted) throw signal.reason;
          throw error;
        },
      );
      if (Result.isFailure(outcome)) throw outcome.failure;
      await details.options.afterReady?.(outputs, { signal });
    },
    release: ({ signal }) => running.remove({ signal }),
  };
  return result;
}

/** The host port to reach `port` on: its own on the host network, the published one otherwise. */
function listeningPort(running: RunningContainer, options: ContainerOptions, port: number) {
  return options.network === 'host' ? port : running.ports[port];
}

function published(
  running: RunningContainer,
  options: ContainerOptions,
  details: { readonly image: string; readonly name: string },
): Lease<Record<string, string>> {
  const { image } = details;
  const { port, expose } = options;
  const mapped = port === undefined ? undefined : listeningPort(running, options, port);
  if (port !== undefined && mapped === undefined)
    throw new Error(`Container ${image} did not publish port ${port}`);
  const address = mapped === undefined ? undefined : { host: running.host, port: mapped };
  const outputs: Record<string, string> = {
    host: running.host,
    port: String(mapped ?? ''),
    address: address ? `${address.host}:${address.port}` : '',
  };
  for (const [name, build] of Object.entries(expose ?? {})) {
    if (!address) throw new Error(`Container output "${name}" needs a published port`);
    outputs[name] = build(address);
  }
  return lease(running, { options, name: details.name }, address, outputs);
}

/** Says when the engine cannot take the grace as asked. */
function reportStopGrace(stopTimeoutMs: number | undefined, context: AcquireContext) {
  if (stopTimeoutMs === undefined || stopTimeoutMs % 1000 === 0) return;
  const seconds = stopSeconds(stopTimeoutMs);
  context.report(
    `Stop grace ${stopTimeoutMs} ms: an engine that takes whole seconds uses ${seconds} s`,
    'detail',
  );
}

function startContainer(
  runtime: ContainerRuntime,
  spec: ContainerSpec,
  options: ContainerOptions,
  context: AcquireContext,
) {
  const { signal } = context;
  reportStopGrace(options.stopTimeoutMs, context);
  let cleanupFailure: { cause: unknown } | undefined;
  let transferred = false;
  const program = Effect.scoped(
    Effect.gen(function* () {
      const running = yield* Effect.acquireRelease(
        Effect.tryPromise({ try: () => runtime.run(spec, { signal }), catch: (error) => error }),
        (container) =>
          transferred
            ? Effect.void
            : Effect.suspend(() => {
                const rollback = cleanupDeadline(cleanupTimeoutOf(context));
                // A start that failed gets no grace: what this run got is removed at once.
                const removed = () => runtime.removeAll([container.id], rollback);
                return rollback.run(`The container of "${context.id}"`, removed);
              }).pipe(
                Effect.catch((cause) =>
                  Effect.sync(() => {
                    cleanupFailure = { cause };
                  }),
                ),
              ),
      );
      const result = yield* Effect.try({
        try: () =>
          published(running, options, {
            image: spec.image,
            name: spec.labels['tinfra.resource'] ?? spec.image,
          }),
        catch: (error) => error,
      });
      transferred = true;
      return result;
    }),
  );
  return Effect.gen(function* () {
    const outcome = yield* Effect.result(program);
    if (Result.isSuccess(outcome)) return outcome.success;
    return yield* Effect.fail(
      cleanupFailure ? combineFailures([outcome.failure, cleanupFailure.cause]) : outcome.failure,
    );
  });
}

/** The image to run: the one named, or the one built from the Dockerfile (which is never pulled). */
async function imageOf(
  runtime: ContainerRuntime,
  options: ContainerOptions,
  context: AcquireContext,
): Promise<{ readonly image: string; readonly pull?: ContainerSpec['pull'] }> {
  if (options.build === undefined)
    return { image: options.image, ...(options.pull === undefined ? {} : { pull: options.pull }) };
  const directory = resolve(options.build.context);
  context.report(`Building ${context.id} from ${directory}`);
  const started = performance.now();
  const image = await runtime.build(
    { ...options.build, context: directory },
    { signal: context.signal, onProgress: (line) => context.report(line, 'detail') },
  );
  context.report(`Built ${context.id} in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  return { image, pull: 'never' };
}

/** The sandbox options of the spec: network, mounts, capabilities and stop time, when given. */
function hostSpec(
  options: ContainerOptions,
  binds: ContainerSpec['binds'],
): Partial<ContainerSpec> {
  const { network, volumes, capAdd, capDrop, stopTimeoutMs } = options;
  return {
    ...(network === undefined ? {} : { network }),
    ...(binds === undefined ? {} : { binds }),
    ...(volumes === undefined ? {} : { volumes }),
    ...(capAdd === undefined ? {} : { capAdd }),
    ...(capDrop === undefined ? {} : { capDrop }),
    ...(stopTimeoutMs === undefined ? {} : { stopTimeoutMs }),
  };
}

/** What to run: the image to start with the options' port and command, the inputs and the labels. */
function specOf(
  options: ContainerOptions,
  run: {
    readonly image: string;
    readonly pull?: ContainerSpec['pull'];
    readonly env: Readonly<Record<string, string>>;
    readonly labels: Readonly<Record<string, string>>;
    readonly binds: ContainerSpec['binds'];
  },
): ContainerSpec {
  const { port, hostPort, command, network } = options;
  return {
    image: run.image,
    ...(run.pull === undefined ? {} : { pull: run.pull }),
    env: run.env,
    ports: port === undefined || network === 'host' ? [] : [port],
    ...hostSpec(options, run.binds),
    ...(port !== undefined && hostPort !== undefined ? { hostPorts: { [port]: hostPort } } : {}),
    ...(command ? { command } : {}),
    labels: run.labels,
  };
}

export function provider(
  names: readonly string[],
  options: ContainerOptions,
): Provider<unknown, Record<string, string>> {
  return {
    kind: 'container',
    ownership: 'owned',
    outputs: names,
    async acquire(_config, inputs, context) {
      const runtime = context.capabilities.containers;
      if (!runtime)
        throw new Error(
          'No container platform is available: pass capabilities.containers (for example docker() from tinfra)',
        );
      const binds = await resolveBinds(options.binds);
      const built = await imageOf(runtime, options, context);
      const labels = {
        'tinfra.session': context.session,
        'tinfra.resource': context.id,
        [ownerLabel]: formatOwner(await currentOwner()),
      };
      const program = startContainer(
        runtime,
        specOf(options, { ...built, env: inputs, labels, binds }),
        options,
        context,
      );
      let completed: { outcome: Result.Result<Lease<Record<string, string>>, unknown> } | undefined;
      const run = Effect.uninterruptible(
        Effect.gen(function* () {
          completed = { outcome: yield* Effect.result(program) };
        }),
      );
      await Effect.runPromise(run, { signal: context.signal }).catch((error: unknown) => {
        if (!completed) throw error;
      });
      if (!completed) throw new Error('Container acquisition did not produce a result');
      if (Result.isFailure(completed.outcome)) throw completed.outcome.failure;
      return completed.outcome.success;
    },
  };
}
