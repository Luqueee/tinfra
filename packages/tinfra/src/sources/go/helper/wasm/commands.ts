import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { Readable } from 'node:stream';
import { Effect, Schema } from 'effect';
import { GoWasmError, title } from './errors';

/** The commands `golang.org/x/tools/go/packages` runs for the analyzer's load mode. */
const envArgs = ['env', '-json', 'GOARCH', 'GOVERSION'];
const listFields =
  'Name,ImportPath,Error,Dir,GoFiles,IgnoredGoFiles,IgnoredOtherFiles,CFiles,CgoFiles,CXXFiles,' +
  'MFiles,HFiles,FFiles,SFiles,SwigFiles,SwigCXXFiles,SysoFiles,CompiledGoFiles,DepOnly,Imports,' +
  'ImportMap,Export,DepsErrors,Module';
const listArgs = [
  'list',
  '-e',
  `-json=${listFields}`,
  '-compiled=true',
  '-test=false',
  '-export=true',
  '-deps=true',
  '-find=false',
  '-buildvcs=false',
  '-pgo=off',
  '--',
  '.',
];
const maxStdout = 64 * 1024 * 1024;
const maxStderr = 4 * 1024 * 1024;
/** Failures of `go list` that `go/packages` reports even when packages were written. */
const fatalList = /flag provided but not defined|unexpected directory layout|go: no such tool/;
const overridden = ['GOPACKAGESDRIVER', 'GOFLAGS', 'GOTOOLCHAIN', 'GOWORK', 'CGO_ENABLED'];
const decodeEnv = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ GOARCH: Schema.String, GOVERSION: Schema.String })),
);

function goEnvironment(cwd: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of overridden) delete env[name];
  return Object.assign(env, {
    GOPACKAGESDRIVER: 'off',
    GOFLAGS: '-mod=readonly',
    GOTOOLCHAIN: 'local',
    GOWORK: 'off',
    CGO_ENABLED: '0',
    PWD: cwd,
  });
}

interface Exit {
  readonly error?: Error;
  readonly code?: number | null;
  readonly signal?: string | null;
}

interface Command {
  readonly child: ChildProcessByStdio<null, Readable, Readable>;
  /** Settles once the process could not start or has exited and closed its output. */
  readonly finished: Promise<Exit>;
  readonly stdout: () => string;
  readonly stderr: () => string;
  readonly overflowed: () => boolean;
}

/** Keeps at most `limit` bytes of a stream. */
function capture(stream: Readable, limit: number, overflow: () => void = () => {}) {
  const chunks: Buffer[] = [];
  let size = 0;
  stream.on('data', (chunk: Buffer) => {
    const kept = chunk.subarray(0, limit - size);
    chunks.push(kept);
    size += kept.length;
    if (kept.length < chunk.length) overflow();
  });
  return () => Buffer.concat(chunks).toString('utf8');
}

function start(args: readonly string[], cwd: string): Command {
  const child = spawn('go', args, {
    cwd,
    env: goEnvironment(cwd),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Listening first: out of file descriptors the child has no pipes and still emits `error`, which
  // would crash the process if the pipes threw before anything listened.
  const finished = new Promise<Exit>((resolve) => {
    child.on('error', (error) => resolve({ error }));
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  let overflowed = false;
  const stdout = capture(child.stdout, maxStdout, () => {
    overflowed = true;
    child.kill('SIGKILL');
  });
  const stderr = capture(child.stderr, maxStderr);
  return { child, finished, stdout, stderr, overflowed: () => overflowed };
}

/** Interrupts a still running command as `go/packages` does, then kills it, and waits for it. */
const stop = ({ child, finished }: Command) =>
  Effect.promise(async () => {
    child.kill('SIGINT');
    const force = setTimeout(() => {
      child.kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
    }, 1000);
    await finished;
    clearTimeout(force);
  });

/** The first `go` on PATH, as Go's `exec.LookPath` names it in errors. */
function goPath(): string {
  const executable = process.platform === 'win32' ? 'go.exe' : 'go';
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    const path = join(directory || '.', executable);
    try {
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return path;
    } catch {
      continue;
    }
  }
  return 'go';
}

function spawnFailure(framework: string, cause: unknown): GoWasmError {
  const code = cause instanceof Error && 'code' in cause ? cause.code : undefined;
  if (code === 'ENOENT') {
    const path = process.platform === 'win32' ? '%PATH%' : '$PATH';
    return new GoWasmError({
      message: `${title(framework)} source analysis requires Go 1.25 on PATH: exec: "go": executable file not found in ${path}`,
      cause,
    });
  }
  if (code === 'ENOTDIR')
    return new GoWasmError({
      message: `err: fork/exec ${goPath()}: not a directory: stderr:`,
      cause,
    });
  return new GoWasmError({ message: `couldn't run 'go': ${String(cause)}`, cause });
}

/**
 * Runs one fixed Go command and returns its output. `keepOutput` accepts what a command that exited
 * with a failure had written; a killed command always fails.
 */
const go = (
  framework: string,
  args: readonly string[],
  cwd: string,
  keepOutput: (stdout: string, stderr: string) => boolean = () => false,
) =>
  Effect.acquireUseRelease(
    Effect.try({
      try: () => start(args, cwd),
      catch: (cause) => spawnFailure(framework, cause),
    }),
    (command) =>
      Effect.gen(function* () {
        const { error, code, signal } = yield* Effect.promise(() => command.finished);
        if (error) return yield* spawnFailure(framework, error);
        if (command.overflowed())
          return yield* new GoWasmError({ message: 'stdout maxBuffer length exceeded' });
        const stdout = command.stdout();
        const stderr = command.stderr();
        if (code !== 0 && (signal || !keepOutput(stdout, stderr))) {
          const status = signal ? `signal: ${signal}` : `exit status ${code}`;
          return yield* new GoWasmError({ message: `err: ${status}: stderr: ${stderr}`.trim() });
        }
        return stdout;
      }),
    stop,
  );

/** What the WebAssembly analyzer needs from the host toolchain for the module at `cwd`. */
export const goPackages = (framework: string, cwd: string) =>
  Effect.gen(function* () {
    const [env, list] = yield* Effect.all(
      [
        go(framework, envArgs, cwd),
        // As `go/packages` with export data: a failed build still lists every package.
        go(framework, listArgs, cwd, (stdout, stderr) => stdout !== '' && !fatalList.test(stderr)),
      ],
      { concurrency: 2 },
    );
    const { GOARCH, GOVERSION } = yield* Effect.try({
      try: () => decodeEnv(env),
      catch: (cause) => new GoWasmError({ message: `Unexpected go env output: ${env}`, cause }),
    });
    return { list, goarch: GOARCH, goVersion: GOVERSION };
  });
