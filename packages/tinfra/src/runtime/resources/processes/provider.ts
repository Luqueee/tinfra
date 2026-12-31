import { readFile } from 'node:fs/promises';
import { Effect, Result } from 'effect';
import type { Lease, Provider } from '..';
import { spawnService, stopService } from './child';
import type { ExitStatus, OwnedChild } from './child';
import { logPath, removeLog } from './logs';
import type { JobConfig, ProcessConfig } from './model';
import { checkPort, fillPort, freePort, wantsPort } from './port';
import { waitForReady, waitStarted } from './readiness';

/** Runs an effect that may fail and rethrows its failure, or the abort reason when `signal` fired. */
export async function settle<A>(
  program: Effect.Effect<A, unknown>,
  signal: AbortSignal,
): Promise<A> {
  const outcome = await Effect.runPromise(Effect.result(program), { signal }).catch(
    (error: unknown) => {
      if (signal.aborted) throw signal.reason;
      throw error;
    },
  );
  if (Result.isFailure(outcome)) throw outcome.failure;
  return outcome.success;
}

/** `signal` is the cleanup deadline: it cuts the grace short and never stops the kill. */
async function release(child: OwnedChild, signal: AbortSignal): Promise<void> {
  await settle(stopService(child, signal), new AbortController().signal);
}

/** Input key under which a service receives the port of a `port()` resource; never reaches the environment. */
export const portInput = 'tinfra.port';

/** A port given up front (fixed or reserved): valid, compatible with the readiness, and free now. */
async function checkedPort(
  given: { readonly port: number; readonly kind: 'fixed' | 'reserved' },
  config: ProcessConfig,
  placeholder: boolean,
  signal: AbortSignal,
) {
  const { port, kind } = given;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new RangeError('Service port must be an integer from 1 to 65535');
  if (config.ready.type === 'started')
    throw new Error(`A ${kind} port requires HTTP or TCP readiness`);
  if (placeholder) throw new Error(`A ${kind} port cannot be combined with {port}`);
  await settle(checkPort(port), signal);
  return port;
}

async function resolvePort(
  config: ProcessConfig,
  reserved: string | undefined,
  placeholder: boolean,
  signal: AbortSignal,
) {
  if (reserved !== undefined)
    return checkedPort({ port: Number(reserved), kind: 'reserved' }, config, placeholder, signal);
  if (config.port !== undefined)
    return checkedPort({ port: config.port, kind: 'fixed' }, config, placeholder, signal);
  return placeholder ? await freePort() : undefined;
}

/** Resolves and checks the port before spawning. */
export async function launch(
  config: ProcessConfig,
  allInputs: Readonly<Record<string, string>>,
  signal: AbortSignal,
) {
  const { [portInput]: reserved, ...inputs } = allInputs;
  const placeholder = wantsPort([...config.command, ...Object.values(inputs)]);
  const port = await resolvePort(config, reserved, placeholder, signal);
  signal.throwIfAborted();
  if (port !== undefined) config.observe?.port?.(port);
  signal.throwIfAborted();
  if (port === undefined || !placeholder)
    return { port, child: spawnService({ ...config, env: inputs }) };
  const env = Object.fromEntries(
    Object.entries(inputs).map(([key, value]) => [key, fillPort(value, port)]),
  );
  const command = config.command.map((part) => fillPort(part, port));
  return { port, child: spawnService({ ...config, command, env }) };
}

export function lease<O extends { readonly log: string }>(
  child: OwnedChild,
  outputs: O,
  ready: (signal: AbortSignal) => Promise<void>,
): Lease<O> {
  return {
    outputs,
    failed: child.stopped.then((error) => {
      throw error;
    }),
    ready: ({ signal }) => ready(signal),
    release: async ({ signal }) => {
      await release(child, signal);
      removeLog(outputs.log);
    },
  };
}

export const processProvider: Provider<ProcessConfig, { url: string; log: string }> = {
  kind: 'process',
  ownership: 'owned',
  outputs: ['url', 'log'],
  async acquire(config, inputs, context) {
    const log = logPath(context.session, context.id);
    const { child, port } = await launch({ ...config, log }, inputs, context.signal);
    const outputs = { url: '', log };
    return lease(child, outputs, async (signal) => {
      const { ready } = config;
      if (ready.type === 'started' || ready.type === 'socket')
        throw new Error('A service with a port needs a port probe');
      outputs.url = await settle(waitForReady(child, ready, { name: context.id, port }), signal);
    });
  },
};

/** A process that never listens: no `url`, ready once it has stayed alive. */
export const startedProvider: Provider<ProcessConfig, { log: string }> = {
  kind: 'process',
  ownership: 'owned',
  outputs: ['log'],
  async acquire(config, inputs, context) {
    const log = logPath(context.session, context.id);
    const { child } = await launch({ ...config, log }, inputs, context.signal);
    return lease(child, { log }, async (signal) => {
      const { ready } = config;
      if (ready.type !== 'started') throw new Error('A service without a port needs `started`');
      await settle(waitStarted(child, ready), signal);
    });
  },
};

function describeExit({ code, signal, startError }: ExitStatus): string {
  if (startError !== undefined) return `could not start: ${startError}`;
  return code === null ? `was ended by ${signal}` : `exited with code ${code}`;
}

/**
 * Runs a command to completion: ready when it exits 0, failed when it exits any other way. The
 * resource keeps no process afterwards, so releasing it only removes its log.
 */
export const jobProvider: Provider<JobConfig, { log: string }> = {
  kind: 'job',
  ownership: 'owned',
  outputs: ['log'],
  async acquire(config, inputs, context) {
    const log = logPath(context.session, context.id);
    const child = spawnService({
      ...config,
      command: config.command,
      cwd: config.cwd,
      env: inputs,
      log,
      ready: { type: 'started' },
    });
    return {
      outputs: { log },
      async ready() {
        const status = await child.exit;
        if (status.code === 0) return;
        const tail = (await readFile(log, 'utf8').catch(() => ''))
          .split('\n')
          .slice(-20)
          .join('\n');
        throw new Error(`Job "${context.id}" ${describeExit(status)}. End of its output:\n${tail}`);
      },
      async release({ signal }) {
        await release(child, signal);
        removeLog(log);
      },
    };
  },
};
