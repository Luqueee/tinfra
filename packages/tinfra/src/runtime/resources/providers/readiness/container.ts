import { Effect } from 'effect';
import { TinfraError } from '../../../errors';
import type { RunningContainer } from '../../containers';
import type { Address, Endpoints } from '../container-options';
import { checkLeaf, checkTree, invalid, probeEndpoint } from './condition';
import type { ReadyLeaf, ReadyTree } from './condition';
import { awaitReady } from './evaluate';
import type { Observation } from './evaluate';
import { httpReady, probeAttempt, tcpOpen } from './probes';
import type { Attempt } from './probes';

/** A condition of a container, whose TCP and HTTP ones can name an endpoint. */
type AtEndpoint = ReadyLeaf & { readonly endpoint?: string };

/** One started container and where the test process reaches it. */
interface Target {
  readonly running: RunningContainer;
  readonly endpoints: Endpoints | undefined;
  readonly at: (port: number) => Address;
  readonly outputs: Readonly<Record<string, string>>;
}

/** Rejects, before the container exists, a declaration that no start of it could satisfy. */
export function checkContainerReady(
  ready: ReadyTree<AtEndpoint>,
  endpoints: Endpoints | undefined,
): void {
  checkTree(ready, (leaf) => {
    checkLeaf(leaf);
    if (leaf.type === 'tcp' || leaf.type === 'http') probeEndpoint(leaf, endpoints);
  });
}

function executes(running: RunningContainer, command: readonly string[]): Attempt {
  return async (signal) => {
    const result = await running.exec(command, { signal });
    // Not the command: it may hold a secret.
    return result.exitCode === 0 || `exec exited ${result.exitCode}`;
  };
}

function logged(running: RunningContainer, matches: RegExp): Attempt {
  // `g` and `y` would make `test` resume where the previous attempt matched.
  const pattern = new RegExp(matches.source, matches.flags.replace(/[gy]/g, ''));
  return async () => {
    const lines = (await running.logs({ sinceStart: true })).match(/[^\r\n]+/g) ?? [];
    return lines.some((line) => pattern.test(line)) || 'no log line matched';
  };
}

function healthy(running: RunningContainer): Attempt {
  return async (signal) => {
    const state = await running.inspect?.({ signal });
    return state?.health === 'healthy' || `image health is ${state?.health ?? 'not reported'}`;
  };
}

function connects(
  leaf: Extract<ReadyLeaf, { type: 'tcp' | 'http' }> & { readonly endpoint?: string },
  { endpoints, at }: Target,
): Attempt {
  const target = probeEndpoint(leaf, endpoints);
  const { host, port } = at(target.port);
  if (leaf.type === 'http') {
    const base = `${target.protocol}://${host}:${port}`;
    return (signal) => httpReady(base, leaf, signal);
  }
  return async (signal) => {
    const result = await tcpOpen(host, port, signal);
    return result === true ? true : `tcp ${result}`;
  };
}

function observationOf(leaf: AtEndpoint, target: Target): Observation {
  switch (leaf.type) {
    case 'exec':
      return { attempt: executes(target.running, leaf.command) };
    case 'log':
      return { attempt: logged(target.running, leaf.matches), event: true };
    case 'imageHealth':
      return { attempt: healthy(target.running) };
    case 'probe':
      return { attempt: probeAttempt(leaf, target.outputs) };
    case 'tcp':
    case 'http':
      return { attempt: connects(leaf, target) };
  }
}

/** `imageHealth` is refused before waiting, also where another condition would be enough. */
async function requireHealth(
  running: RunningContainer,
  ready: ReadyTree<AtEndpoint>,
  signal: AbortSignal,
): Promise<void> {
  let wanted = false;
  checkTree(ready, ({ type }) => {
    wanted ||= type === 'imageHealth';
  });
  if (!wanted) return;
  const state = await running.inspect?.({ signal });
  if (!state) invalid('This container platform cannot report image health');
  if (!state.health) invalid('ready: the image has no health check');
}

/**
 * Fails if the container no longer runs, or runs from another start than the first time it was
 * asked: what readiness saw of the earlier one would not be true of this one.
 */
function sameStart(running: RunningContainer, what: string) {
  let first: string | undefined;
  return Effect.tryPromise({
    try: async (signal) => running.inspect?.({ signal }),
    catch: (error) => error,
  }).pipe(
    Effect.flatMap((state) => {
      first ??= state?.startedAt;
      const ended = state?.running === false ? 'stopped' : undefined;
      const why = ended ?? (state?.startedAt === first ? undefined : 'restarted');
      return why
        ? Effect.fail(new TinfraError('resource_failed', `${what} ${why} while starting`))
        : Effect.void;
    }),
  );
}

/**
 * Fails as soon as the container stops or restarts; what it wrote before must not win over that.
 */
function whileRunning(running: RunningContainer, what: string, wait: Effect.Effect<void, unknown>) {
  if (!running.inspect) return wait;
  const check = sameStart(running, what);
  const watch = check.pipe(Effect.andThen(Effect.sleep(500)), Effect.forever);
  return check.pipe(Effect.andThen(Effect.raceFirst(wait, watch)), Effect.andThen(check));
}

/** Waits for the declared readiness of a started container; fails as soon as it stops running. */
export function containerReady(target: Target, ready: ReadyTree<AtEndpoint>, what: string) {
  const { running } = target;
  const health = Effect.tryPromise({
    try: (signal) => requireHealth(running, ready, signal),
    catch: (error) => error,
  });
  return awaitReady(ready, (leaf) => observationOf(leaf, target), {
    what,
    around: (wait) => health.pipe(Effect.andThen(whileRunning(running, what, wait))),
  });
}
