import { realpath } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Effect, Result, Semaphore } from 'effect';
import { embedded } from '../../../../infrastructure/embedded';
import type { Embedded } from '../../../../infrastructure/embedded';
import { sha256 } from '../../../core';
import { goPackages } from './commands';
import { GoWasmError, title } from './errors';
import { runWorker } from './worker';

const timeout = 30_000;
// Each analysis runs `go list` and a Go runtime of its own: unbounded, 48 at once peak near 1 GiB
// of memory, 8 at a time near 400 MiB in about the same wall time.
const slots = Semaphore.makeUnsafe(Math.min(8, availableParallelism()));
const ids = {
  wasm: 'go-discovery-wasm',
  runtime: 'go-discovery-runtime',
  worker: 'go-discovery-worker',
};
// Creating the handle does no I/O; it keeps the compiled module for the whole process.
const packaged = embedded();

function assetFailure(cause: unknown): GoWasmError {
  const reason = cause instanceof Error ? cause.message : String(cause);
  const message = `Cannot load the Go analyzer packaged with tinfra: ${reason}. Reinstall tinfra (from a source checkout, build it with Go installed); an application that bundles tinfra must keep it external, because the analyzer is read from tinfra's own dist/embedded`;
  return new GoWasmError({ message, cause });
}

const load = (assets: Embedded) =>
  Effect.tryPromise({
    try: (signal) =>
      Promise.all([
        assets.wasm(ids.wasm).compile({ signal }),
        assets.file(ids.runtime).text({ signal }),
        assets.file(ids.worker).text({ signal }),
      ]),
    catch: assetFailure,
  });

interface Invocation {
  readonly framework: string;
  readonly root: string;
  /** The analyzer's command line, starting with the framework and root. */
  readonly args: readonly string[];
}

const listed = (framework: string, root: string) =>
  Effect.flatMap(
    Effect.promise(() => realpath(root).catch(() => undefined)),
    // A root that cannot be resolved runs no command: the analyzer reports why.
    (cwd) =>
      cwd === undefined
        ? Effect.succeed({ list: '', goarch: '', goVersion: '' })
        : goPackages(framework, cwd),
  );

const analysis = ({ framework, root, args }: Invocation, assets: Embedded) =>
  Effect.gen(function* () {
    const [module, runtime, script] = yield* load(assets);
    const windows = process.platform === 'win32';
    const request = { args, windows, ...(yield* listed(framework, root)) };
    return yield* runWorker(framework, script, { module, runtime, request });
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () =>
        Effect.fail(
          new GoWasmError({
            message: `${title(framework)} analyzer timed out after ${timeout / 1000} seconds`,
          }),
        ),
    }),
    // Outside the timeout: waiting for a slot is not analysis time.
    slots.withPermits(1),
  );

/**
 * The WebAssembly counterpart of running the analyzer executable with `args`. Resolves with its
 * standard output; rejects with a `GoWasmError` once every command and worker has stopped.
 *
 * @param assets - Holds the analyzer; defaults to the ones packaged with tinfra.
 */
export async function runWasmAnalyzer(
  invocation: Invocation,
  signal: AbortSignal,
  assets: Embedded = packaged,
): Promise<string> {
  const aborted = () =>
    new GoWasmError({ message: 'The operation was aborted', cause: signal.reason });
  if (signal.aborted) throw aborted();
  const result = await Effect.runPromise(Effect.result(analysis(invocation, assets)), {
    signal,
  }).catch((cause: unknown) => {
    throw signal.aborted ? aborted() : cause;
  });
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

/** Identifies the packaged analyzer that would run, for the discovery cache. */
export async function wasmAnalyzerIdentity(assets: Embedded = packaged): Promise<string> {
  const files = await Promise.all(Object.values(ids).map((id) => assets.file(id).bytes()));
  return `wasm:${files.map((bytes) => sha256(bytes)).join(':')}`;
}
