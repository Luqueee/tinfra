import { Worker } from 'node:worker_threads';
import { Effect } from 'effect';
import { GoWasmError, title } from './errors';

/** What `analyzer/wasm/worker.js` receives. */
export interface WorkerInput {
  readonly module: WebAssembly.Module;
  /** Source of the toolchain's `wasm_exec.js`. */
  readonly runtime: string;
  readonly request: {
    readonly args: readonly string[];
    readonly list: string;
    readonly goarch: string;
    readonly goVersion: string;
    /** The paths in `args` and `list` are Windows ones. */
    readonly windows: boolean;
  };
}

type Response = { readonly stdout?: string; readonly error?: string };
type Message = { readonly log: Uint8Array } | { readonly response: Response | undefined };
type Outcome = { readonly response?: Response | undefined; readonly cause?: unknown };

interface Analysis {
  readonly worker: Worker;
  /** Settles with the response, the worker's error, or neither when it just exits. */
  readonly finished: Promise<Outcome>;
  /** What the Go runtime printed. */
  readonly log: () => string;
}

const maxLog = 64 * 1024;
const maxReport = 4 * 1024 * 1024;
const terminationWait = 5000;

function start(script: string, input: WorkerInput): Analysis {
  const worker = new Worker(script, { eval: true, workerData: input, stdout: true, stderr: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  const finished = new Promise<Outcome>((resolve) => {
    worker.on('message', (message: Message) => {
      if ('response' in message) return resolve({ response: message.response });
      const kept = message.log.subarray(0, maxLog - size);
      chunks.push(kept);
      size += kept.length;
    });
    worker.on('error', (cause) => resolve({ cause }));
    worker.on('exit', () => resolve({}));
  });
  return { worker, finished, log: () => Buffer.concat(chunks).toString('utf8').trim() };
}

const terminate = ({ worker }: Analysis) =>
  Effect.promise(async () => {
    // shortcut: Bun 1.5.0 cannot terminate a thread looping in WebAssembly without calling into
    // JavaScript; it keeps a core busy until `process.exit`. A Go loop that allocates does call out
    // (the collector reads the clock), so only an analyzer bug spins this way. A child process per
    // analysis would stop it but adds ~65 ms to each under Bun; stop waiting instead of hanging.
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      worker.terminate(),
      new Promise((resolve) => (timer = setTimeout(resolve, terminationWait))),
    ]);
    clearTimeout(timer);
  });

/** Runs one analysis in its own thread and Go runtime and returns the report it writes. */
export const runWorker = (framework: string, script: string, input: WorkerInput) =>
  Effect.acquireUseRelease(
    Effect.try({
      try: () => start(script, input),
      catch: (cause) =>
        new GoWasmError({ message: `Cannot start the analyzer worker: ${String(cause)}`, cause }),
    }),
    ({ finished, log }) =>
      Effect.gen(function* () {
        const { response, cause } = yield* Effect.promise(() => finished);
        if (response?.error !== undefined)
          return yield* new GoWasmError({ message: response.error.trim() });
        if (response?.stdout === undefined) {
          const reason = log() || (cause instanceof Error ? String(cause) : '');
          const message = reason || `${title(framework)} analyzer process failed`;
          return yield* new GoWasmError({ message, cause });
        }
        if (Buffer.byteLength(response.stdout) > maxReport)
          return yield* new GoWasmError({ message: 'stdout maxBuffer length exceeded' });
        return response.stdout;
      }),
    terminate,
  );
