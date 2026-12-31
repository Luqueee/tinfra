import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { Effect } from 'effect';
import { waitUntil } from '../../providers';
import type { OwnedChild } from '../child';
import type { ProcessConfig, SocketReady } from '../model';

const placeholder = '{dir}';

interface Prepared {
  readonly dir: string;
  readonly config: ProcessConfig;
  readonly inputs: Record<string, string>;
}

/** Whether any string holds the `{dir}` placeholder. */
export function wantsDir(values: Iterable<string>): boolean {
  for (const value of values) if (value.includes(placeholder)) return true;
  return false;
}

/** Writes `files` into `dir` and fills `{dir}` in everything the process is given. */
async function populate(
  dir: string,
  config: ProcessConfig,
  inputs: Readonly<Record<string, string>>,
): Promise<Prepared> {
  const fill = (value: string) => value.replaceAll(placeholder, dir);
  for (const [name, content] of Object.entries(config.files ?? {})) {
    const target = resolve(dir, name);
    if (!target.startsWith(dir + sep)) throw new Error(`File name escapes the directory: ${name}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, fill(content), { mode: 0o600 });
  }
  const ready =
    config.ready.type === 'socket'
      ? { ...config.ready, path: fill(config.ready.path) }
      : config.ready;
  return {
    dir,
    config: { ...config, command: config.command.map(fill), ready },
    inputs: Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, fill(value)])),
  };
}

/** The directory is removed when the effect that used it ends; removal never fails. */
export const removeDir = (dir: string) =>
  Effect.promise(() => rm(dir, { recursive: true, force: true }));

/**
 * Creates the private directory of a run, writes `files` into it and replaces every `{dir}` in the
 * command, environment, file contents and socket path. Unix socket paths are short (about 100
 * bytes), so the directory is created directly under the system temporary directory. If anything
 * fails after the directory exists, it is removed before the failure is reported.
 */
export function prepareDir(config: ProcessConfig, inputs: Readonly<Record<string, string>>) {
  return Effect.tryPromise({
    try: () => mkdtemp(join(tmpdir(), 'tinfra-')),
    catch: (error) => error,
  }).pipe(
    Effect.flatMap((dir) =>
      Effect.tryPromise({ try: () => populate(dir, config, inputs), catch: (error) => error }).pipe(
        Effect.onError(() => removeDir(dir)),
      ),
    ),
  );
}

/** One attempt to connect to a Unix socket; reports a short reason when it cannot. */
function socketOpen(path: string, signal: AbortSignal): Promise<true | string> {
  return new Promise((done) => {
    const socket = connect({ path, timeout: 1000, signal });
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      done('connection timed out');
    });
    socket.once('error', (error: NodeJS.ErrnoException) => done(error.code ?? 'connection failed'));
  });
}

/** Ready once the socket accepts a connection; fails if the process exits first. */
export function waitSocket(child: OwnedChild, probe: SocketReady, name: string) {
  const timeoutMs = probe.timeoutMs ?? 30_000;
  const stopped = Effect.promise(() => child.stopped).pipe(
    Effect.flatMap((error) => Effect.fail(error)),
  );
  return waitUntil(
    async (signal) => {
      const result = await socketOpen(probe.path, signal);
      return result === true ? true : `socket ${result}`;
    },
    { what: `"${name}"`, timeoutMs, probe: probe.type, intervalMs: 50 },
  ).pipe(Effect.raceFirst(stopped));
}
