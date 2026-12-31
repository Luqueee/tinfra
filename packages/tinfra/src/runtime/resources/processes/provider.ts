import { readFile } from 'node:fs/promises';
import { Effect, Result } from 'effect';
import type { Lease, Provider } from '..';
import { spawnService, stopService } from './child';
import type { ExitStatus, OwnedChild } from './child';
import { logPath, removeLog } from './logs';
import type { JobConfig, PortReady, ProcessConfig, StartedReady } from './model';
import { checkPort, fillPort, freePort, invalidListen, isPort, parsePort, wantsPort } from './port';
import { isSocket, waitReady, waitStarted, watchLines } from './readiness';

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

/**
 * Input key under which a service receives a referenced `listen.port`; never reaches the
 * environment. No variable name can hold a NUL, so no declared one collides with it.
 */
export const portInput = '\0tinfra.port';

/** Takes the referenced port out of the inputs; without one they are the environment as they are. */
function splitPort(allInputs: Readonly<Record<string, string>>) {
  if (!Object.hasOwn(allInputs, portInput)) return { referenced: undefined, inputs: allInputs };
  const { [portInput]: referenced, ...inputs } = allInputs;
  return { referenced, inputs };
}

/** The port of this run: the one given up front, checked to be free now, or a free one. */
async function resolvePort(
  config: ProcessConfig,
  referenced: string | undefined,
  signal: AbortSignal,
) {
  const given = referenced === undefined ? config.listen?.port : parsePort(referenced);
  if (given === undefined)
    return config.listen || wantsPort(config.command) ? await freePort() : undefined;
  if (!isPort(given)) throw invalidListen('`listen.port` must be an integer from 1 to 65535');
  await settle(checkPort(given), signal);
  return given;
}

/** Adds the port under `name`; the values of the declaration are never rewritten. */
function listenEnv(
  name: string | undefined,
  inputs: Readonly<Record<string, string>>,
  port: number | undefined,
) {
  if (name === undefined) return inputs;
  const value = String(port);
  if (Object.hasOwn(inputs, name) && inputs[name] !== value)
    throw invalidListen(`\`listen.env\` sets ${name}, and \`env\` gives it another value`);
  return { ...inputs, [name]: value };
}

/** Resolves and checks the port before spawning. */
export async function launch(
  config: ProcessConfig,
  allInputs: Readonly<Record<string, string>>,
  signal: AbortSignal,
  heard?: (line: string) => void,
) {
  const { referenced, inputs } = splitPort(allInputs);
  const port = await resolvePort(config, referenced, signal);
  const env = listenEnv(config.listen?.env, inputs, port);
  signal.throwIfAborted();
  if (port !== undefined) config.observe?.port?.(port);
  signal.throwIfAborted();
  const command =
    port === undefined ? config.command : config.command.map((part) => fillPort(part, port));
  return { port, child: spawnService({ ...config, command, env }, heard) };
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

function conditionsOf({ ready }: ProcessConfig): PortReady | StartedReady {
  if (isSocket(ready)) throw new Error('A socket service has its own provider');
  return ready;
}

/** Spawns a process that is listening for its conditions from its first line. */
async function begin(
  config: ProcessConfig,
  inputs: Readonly<Record<string, string>>,
  context: { readonly id: string; readonly session: string; readonly signal: AbortSignal },
) {
  const ready = conditionsOf(config);
  const log = logPath(context.session, context.id);
  const lines = watchLines(ready);
  const { child, port } = await launch({ ...config, log }, inputs, context.signal, (line) =>
    lines.line(line),
  );
  const spawnedAt = performance.now();
  return {
    child,
    port,
    log,
    ready,
    lines,
    start: { name: context.id, printed: lines.printed, spawnedAt },
  };
}

export const processProvider: Provider<ProcessConfig, { url: string; log: string }> & {
  readonly ownership: 'owned';
} = {
  kind: 'process',
  ownership: 'owned',
  outputs: ['url', 'log'],
  async acquire(config, inputs, context) {
    const { child, port, log, ready, lines, start } = await begin(config, inputs, context);
    const outputs = { url: '', log };
    return lease(child, outputs, async (signal) => {
      await settle(waitReady(child, ready, { ...start, outputs }, { port }), signal);
      lines.stop();
    });
  },
};

/** A process without a port: no `url`. */
export const portlessProvider: Provider<ProcessConfig, { log: string }> & {
  readonly ownership: 'owned';
} = {
  kind: 'process',
  ownership: 'owned',
  outputs: ['log'],
  async acquire(config, inputs, context) {
    const { child, log, ready, lines, start } = await begin(config, inputs, context);
    const outputs = { log };
    return lease(child, outputs, async (signal) => {
      // `started` alone is its settling time, which no deadline bounds.
      const wait =
        'type' in ready && ready.type === 'started'
          ? waitStarted(child, ready)
          : waitReady(child, ready, { ...start, outputs });
      await settle(wait, signal);
      lines.stop();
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
export const jobProvider: Provider<JobConfig, { log: string }> & {
  readonly ownership: 'owned';
} = {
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
