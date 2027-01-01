import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Effect, Option } from 'effect';
import type { ComponentRuntime } from '../model';
import { closureScript, guardScript } from './guard';

const tailBytes = 64 * 1024;

/** A component to load: its files, its entry and how to run it. */
export interface Load {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly entry: string;
  readonly runtime: ComponentRuntime;
  readonly executable?: string | undefined;
  readonly timeoutMs: number;
  /** Directory the component is extracted under. */
  readonly parent: string;
}

function onPath(name: string): string | undefined {
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  for (const dir of (process.env['PATH'] ?? '').split(delimiter)) {
    // `bun run` can put a `node` that is Bun itself on the PATH, in a `bun-node-*` directory.
    if (name === 'node' && basename(dir).startsWith('bun-node-')) continue;
    const path = join(dir || '.', file);
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      // Not in this directory.
    }
  }
  return undefined;
}

/** Writes the guard and an empty bunfig into `root`, and returns the arguments that run `script`. */
async function guarded(
  root: string,
  runtime: ComponentRuntime,
  guard: string,
  script: string,
): Promise<string[]> {
  const preload = join(root, 'guard.mjs');
  const config = join(root, 'bunfig.toml');
  // Ends the search for a `package.json` in the parents without choosing a module type.
  await writeFile(join(root, 'package.json'), '{}');
  await writeFile(preload, guard);
  await writeFile(config, '');
  return runtime === 'bun'
    ? ['--no-install', '--no-env-file', `--config=${config}`, '--preload', preload, '-e', script]
    : ['--import', pathToFileURL(preload).href, '--input-type=module', '-e', script];
}

/** Writes the component under `root/files` with the guard beside it, and returns the arguments. */
async function prepare(root: string, load: Load): Promise<string[]> {
  const files = join(root, 'files');
  for (const [path, bytes] of load.files) {
    await mkdir(dirname(join(files, path)), { recursive: true });
    await writeFile(join(files, path), bytes);
  }
  const script = `await import(${JSON.stringify(pathToFileURL(join(files, load.entry)).href)}); process.exit(0);`;
  return guarded(root, load.runtime, guardScript(files), script);
}

/** The runtime of this process when the component allows it, else the other one from PATH. */
function runtimeFor(allowed: readonly ComponentRuntime[] | undefined) {
  const own: ComponentRuntime = 'bun' in process.versions ? 'bun' : 'node';
  if (!allowed || allowed.includes(own)) return { runtime: own, executable: process.execPath };
  const runtime: ComponentRuntime = own === 'bun' ? 'node' : 'bun';
  const executable = onPath(runtime);
  if (executable === undefined)
    throw new Error(`The component needs "${runtime}", and there is none in PATH`);
  return { runtime, executable };
}

/** How to run a script of the owner beside the files of a component, which stay where they are. */
export interface ResidentLaunch {
  /** Where the component's files are, without symbolic links. */
  readonly files: string;
  /** Executable and arguments. */
  readonly command: readonly [string, ...string[]];
}

/**
 * Prepares running `script` under the closure guard of the component in `directory`. Everything
 * generated goes into `root`; nothing is written beside the component.
 */
export async function residentLaunch(
  root: string,
  component: { readonly directory: string; readonly runtimes?: readonly ComponentRuntime[] },
  script: string,
): Promise<ResidentLaunch> {
  const { runtime, executable } = runtimeFor(component.runtimes);
  const files = await realpath(component.directory);
  const args = await guarded(root, runtime, closureScript(files), script);
  return { files, command: [executable, ...args] };
}

/** Starts the runtime in its own process group, so that stopping it also stops what it started. */
function start(executable: string, args: readonly string[], root: string) {
  const child = spawn(executable, [...args], {
    cwd: root,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      HOME: root,
      TMPDIR: root,
      ...(process.env['SystemRoot'] ? { SystemRoot: process.env['SystemRoot'] } : {}),
    },
  });
  let tail = Buffer.alloc(0);
  const keep = (chunk: Buffer) => {
    tail = Buffer.concat([tail, chunk]).subarray(-tailBytes);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  // The lib target predates Promise.withResolvers.
  const exited = new Promise<string>((done) => {
    child.once('error', (error) => done(error.message));
    child.once('exit', (code, signal) =>
      done(code === 0 ? '' : `it ended with ${signal ?? `exit code ${code}`}`),
    );
  });
  const closed = new Promise<void>((done) => child.once('close', () => done()));
  const stop = () => {
    try {
      if (child.pid !== undefined && process.platform !== 'win32')
        process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {
      // The group is already gone.
    }
    return closed;
  };
  return { exited, stop, output: () => tail.toString() };
}

const temporary = (parent: string) =>
  Effect.acquireRelease(
    Effect.promise(async () => realpath(await mkdtemp(join(parent, 'tinfra-conformance-')))),
    (root) => Effect.promise(() => rm(root, { recursive: true, force: true })),
  );

/** Runs `use` in a new empty directory, which is removed when it ends, however it ends. */
export const inTemporaryDirectory = (use: (directory: string) => Promise<void>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.flatMap(temporary(tmpdir()), (directory) =>
        Effect.tryPromise({ try: () => use(directory), catch: (error) => error }),
      ),
    ),
  );

/** Why the entry did not load, or `undefined` when it did. Nothing is left running or on disk. */
export const loadFailure = (load: Load) =>
  Effect.scoped(
    Effect.gen(function* () {
      const executable = load.executable ?? onPath(load.runtime);
      if (executable === undefined) return `there is no "${load.runtime}" in PATH`;
      const root = yield* temporary(load.parent);
      const args = yield* Effect.promise(() => prepare(root, load));
      const run = yield* Effect.scoped(
        Effect.gen(function* () {
          const child = yield* Effect.acquireRelease(
            Effect.sync(() => start(executable, args, root)),
            (running) => Effect.promise(running.stop),
          );
          const exit = yield* Effect.promise(() => child.exited).pipe(
            Effect.timeoutOption(load.timeoutMs),
          );
          return { child, exit };
        }),
      );
      const reason = Option.getOrElse(run.exit, () => `it took more than ${load.timeoutMs} ms`);
      return reason ? `${reason}\n${run.child.output()}` : undefined;
    }),
  );
