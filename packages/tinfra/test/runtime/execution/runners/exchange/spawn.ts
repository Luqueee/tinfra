import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Schema } from 'effect';

const here = new URL('./', import.meta.url);
const hooks = pathToFileURL(fileURLToPath(new URL('resolve.ts', here))).href;

const children = new Set<() => Promise<unknown>>();

/** Kills every fixture that `start` ran, and waits until each one is gone. */
export async function stopAll(): Promise<void> {
  await Promise.all([...children].map((stop) => stop()));
  children.clear();
}

/** Runs a fixture in a process of the runtime of this test, and reads it line by line. */
export function start(fixture: string, cwd: string) {
  const file = fileURLToPath(new URL(fixture, here));
  const child = spawn(process.execPath, ['--import', hooks, file], { cwd });
  const exited = new Promise<number | null>((done) => child.once('close', done));
  children.add(() => {
    child.kill('SIGKILL');
    return exited;
  });
  const errors: string[] = [];
  child.stderr.on('data', (chunk: Buffer) => errors.push(chunk.toString()));
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const line = async (): Promise<string> => {
    const next = await lines.next();
    if (next.done) throw new Error(`${fixture} ended: ${errors.join('')}`);
    return next.value;
  };
  return { child, line, exited };
}

/** Reads JSON that a test or a fixture wrote, and fails on another shape. */
export const json = <T, E>(schema: Schema.Codec<T, E>) =>
  Schema.decodeUnknownSync(Schema.fromJsonString(schema));

const readStart = json(
  Schema.Struct({
    pid: Schema.Number,
    argv: Schema.Array(Schema.String),
    env: Schema.Record(Schema.String, Schema.String),
  }),
);

/** What each start of the service `file` recorded. */
export async function starts(file: string) {
  const text = await readFile(file, 'utf8').catch(() => '');
  return text
    .split('\n')
    .filter(Boolean)
    .map((entry) => readStart(entry));
}

const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** Resolves once `done` answers true; fails after ten seconds. */
export async function until(done: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${String(done)}`);
    await new Promise((next) => setTimeout(next, 20));
  }
}

/** Resolves once no process of `pids` is left; fails after ten seconds. */
export const gone = (pids: readonly number[]) => until(() => !pids.some(alive));
