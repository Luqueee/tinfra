import { Effect } from 'effect';
import { TinfraError } from '../../errors';
import { awaitReady, checkLeaf, checkTree, httpReady, probeAttempt, tcpOpen } from '../providers';
import type { Observation } from '../providers';
import type { OwnedChild } from './child';
import { matches } from './logs';
import type { PortReady, ProcessConfig, SocketReady, StartedReady } from './model';

/** Every condition of a process, a bare `started` included. */
type Conditions = PortReady | StartedReady;
type Leaf = Extract<Conditions, { readonly type: string }>;

export function isSocket(ready: ProcessConfig['ready']): ready is SocketReady {
  return typeof ready === 'object' && 'type' in ready && ready.type === 'socket';
}

function checkProcessLeaf(leaf: Leaf): void {
  if (leaf.type === 'started') return;
  if (!['tcp', 'http', 'log', 'probe'].includes(leaf.type))
    throw new TinfraError(
      'invalid_options',
      'A service is ready by "tcp", "http", "log", "probe" or "started"; "socket" cannot be grouped',
    );
  checkLeaf(leaf);
}

/** Refuses a declaration that no process could meet, before anything starts. */
export function checkReady(ready: ProcessConfig['ready']): void {
  if (!isSocket(ready)) checkTree(ready, checkProcessLeaf);
}

function leaves(ready: Conditions): readonly Leaf[] {
  return 'type' in ready ? [ready] : (ready.all ?? ready.any).flatMap(leaves);
}

/** Whether a condition connects to the port of the process. */
export function probesPort(ready: Conditions): boolean {
  return leaves(ready).some(({ type }) => type === 'tcp' || type === 'http');
}

/**
 * Notes which `log` conditions the lines of one start have met. It listens from the first line, so
 * nothing is missed, and never reads the log file, which may hold lines of an earlier start.
 */
export function watchLines(ready: Conditions) {
  const pending = new Set(
    leaves(ready).flatMap((leaf) => (leaf.type === 'log' ? [leaf.matches] : [])),
  );
  return {
    line: (text: string): void => {
      for (const pattern of pending) if (matches(pattern, text)) pending.delete(pattern);
    },
    printed: (pattern: RegExp) => !pending.has(pattern),
    stop: () => pending.clear(),
  };
}

function baseUrl(marker: string): string {
  if (!/^http:\/\/127\.0\.0\.1:[0-9]+\/?$/.test(marker))
    throw new Error(`Invalid TINFRA_READY URL: ${marker}`);
  const url = new URL(marker);
  if (!url.port || Number(url.port) === 0) throw new Error(`Invalid TINFRA_READY port: ${marker}`);
  return url.origin;
}

export function stoppedEarly(child: OwnedChild) {
  return Effect.promise(() => child.stopped).pipe(Effect.flatMap((error) => Effect.fail(error)));
}

/** One start of a process, as its conditions see it. */
interface Start {
  readonly name: string;
  /** What a probe of yours receives; `url` is filled in once it is known. */
  readonly outputs: Record<string, string>;
  readonly printed: (pattern: RegExp) => boolean;
  readonly spawnedAt: number;
}

async function tcpAnswers(base: string, signal: AbortSignal): Promise<true | string> {
  const url = new URL(base);
  const result = await tcpOpen(url.hostname, Number(url.port), signal);
  return result === true ? true : `tcp ${result}`;
}

function observe(leaf: Leaf, { outputs, printed, spawnedAt }: Start): Observation {
  if (leaf.type === 'log')
    return { attempt: async () => printed(leaf.matches) || 'no matching line', event: true };
  if (leaf.type === 'started') {
    const until = spawnedAt + (leaf.settleMs ?? 1000);
    return { attempt: async () => performance.now() >= until || 'not running long enough' };
  }
  const probe = leaf.type === 'probe' ? probeAttempt(leaf, outputs) : undefined;
  return {
    attempt: async (signal) => {
      const base = outputs['url'];
      if (base === '') return 'no ready marker';
      if (probe) return probe(signal);
      if (base === undefined) return 'no port';
      return leaf.type === 'http' ? httpReady(base, leaf, signal) : tcpAnswers(base, signal);
    },
  };
}

/** The loopback URL: the port the process was given, or else what it announces on its output. */
function address(child: OwnedChild, port: number | undefined, name: string, timeoutMs: number) {
  if (port !== undefined) return Effect.succeed(`http://127.0.0.1:${port}`);
  return Effect.promise(() => child.marker).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () =>
        Effect.fail(
          new TinfraError(
            'timeout',
            `"${name}" was not ready within ${timeoutMs} ms (last: no ready marker)`,
          ),
        ),
    }),
    Effect.flatMap((marker) => Effect.try({ try: () => baseUrl(marker), catch: (error) => error })),
  );
}

/**
 * Waits for the conditions and, for a process with a port (`listening`), for its `url`. Fails if the
 * process exits first.
 */
export function waitReady(
  child: OwnedChild,
  ready: Conditions,
  start: Start,
  listening?: { readonly port: number | undefined },
) {
  const { name, outputs } = start;
  const conditions = awaitReady(ready, (leaf) => observe(leaf, start), {
    what: `"${name}"`,
    intervalMs: 50,
  });
  const timeoutMs = ('timeoutMs' in ready ? ready.timeoutMs : undefined) ?? 30_000;
  const url = listening
    ? address(child, listening.port, name, timeoutMs).pipe(
        Effect.tap((base) =>
          Effect.sync(() => {
            outputs['url'] = base;
          }),
        ),
      )
    : Effect.void;
  return Effect.all([url, conditions], { concurrency: 'unbounded', discard: true }).pipe(
    Effect.raceFirst(stoppedEarly(child)),
  );
}

/** Ready once the process has stayed alive for the settling time; fails if it exits before. */
export function waitStarted(child: OwnedChild, probe: StartedReady) {
  return Effect.sleep(probe.settleMs ?? 1000).pipe(Effect.raceFirst(stoppedEarly(child)));
}
