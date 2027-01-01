import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { startedOutputs } from '../../runtime/environment';
import type { CommandOptions } from '../config/options';
import { redactor } from './redact';

export const defaultKeptRuns = 10;

// Only directories named like this are ever removed, so foreign files in the folder stay safe.
const runName = /^\d{8}-\d{6}$/;

export interface KeepSettings {
  readonly dir: string;
  readonly keep?: number;
  readonly now?: Date;
  /** Applied to every file written; when absent the logs are copied as they are. */
  readonly redact?: (text: string) => string;
  /** What the test runner printed, stdout and stderr in arrival order; written as `test.log`. */
  readonly testOutput?: () => string;
}

/**
 * Copies the log of every service and job in `outputs` to `<dir>/<run id>/<name>.log` and the test
 * runner's output to `test.log`, then keeps only the newest `keep` runs in `dir`. Call it before
 * the resources are released.
 */
export async function keepLogs(
  outputs: ReturnType<typeof startedOutputs>,
  options: KeepSettings,
): Promise<void> {
  const { dir, keep = defaultKeptRuns, now = new Date(), redact, testOutput } = options;
  // `test.log` is the test runner's: a resource called `test` gets `test_.log`.
  const logs = Object.entries(outputs).flatMap(([name, values]) =>
    values.log === undefined
      ? []
      : [[name === 'test' ? 'test_' : name.replaceAll(/[^\w.-]/g, '_'), values.log] as const],
  );
  // shortcut: two runs that start within the same second share a folder, so the later one overwrites; add a suffix if that matters.
  // The run id is a sortable UTC timestamp such as `20261217-154501`.
  const target = join(
    dir,
    now.toISOString().slice(0, 19).replaceAll(/[-:]/g, '').replace('T', '-'),
  );
  await mkdir(target, { recursive: true });
  // Whole files and the whole test output are redacted at once, so a secret split across two
  // chunks is still found. shortcut: logs are read into memory, stream them if they get huge.
  for (const [name, log] of logs) {
    const file = join(target, `${name}.log`);
    await (
      redact
        ? readFile(log, 'utf8').then((text) => writeFile(file, redact(text)))
        : copyFile(log, file)
    ).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error; // the resource was released and removed its log
    });
  }
  if (testOutput)
    await writeFile(
      join(target, 'test.log'),
      (redact ?? String)(stripVTControlCharacters(testOutput())),
    );
  const runs = (await readdir(dir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && runName.test(entry.name))
    .map((entry) => entry.name)
    .toSorted();
  for (const old of runs.slice(0, Math.max(0, runs.length - keep)))
    await rm(join(dir, old), { recursive: true, force: true });
}

/**
 * Applies `--logs` to the options of a run: `logs` becomes the settings for {@link keepLogs} and
 * `onOutput` also records what the test runner prints, passing it on unchanged. Without `logs`
 * the options stay as they are.
 */
export function withLogs(
  options: CommandOptions,
  cwd: string,
): Omit<CommandOptions, 'logs'> & { readonly logs?: KeepSettings } {
  const { logs, ...rest } = options;
  if (!logs) return rest;
  const chunks: string[] = [];
  const { redact, skipped } = redactor(logs.redact ?? []);
  for (const name of skipped)
    options.onWarning?.(`Not redacting ${name}: it is unset or shorter than 8 characters.`);
  const settings: KeepSettings = {
    dir: resolve(cwd, logs.dir),
    ...(logs.keep === undefined ? {} : { keep: logs.keep }),
    ...(logs.redact?.length ? { redact } : {}),
    testOutput: () => chunks.join(''),
  };
  return {
    ...rest,
    logs: settings,
    onOutput: (stream: 'stdout' | 'stderr', chunk: string) => {
      chunks.push(chunk);
      options.onOutput?.(stream, chunk);
    },
  };
}
