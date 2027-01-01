import { glob, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Adds the files matching `pattern` under `cwd`; returns whether there were any. */
async function addMatches(files: Set<string>, cwd: string, pattern: string | string[]) {
  let matched = false;
  for await (const file of glob(pattern, {
    cwd,
    exclude: ['**/node_modules/**', '**/.git/**'],
  })) {
    if ((await stat(resolve(cwd, file), { throwIfNoEntry: false }))?.isFile()) {
      files.add(resolve(cwd, file));
      matched = true;
    }
  }
  return matched;
}

/**
 * The files named by `filters` (files, directories or globs), or matching `patterns` when none.
 * With `substring`, a filter that names nothing selects the matching files whose path contains it.
 */
export async function discover(
  cwd: string,
  filters: readonly string[],
  patterns: readonly string[],
  substring?: boolean,
): Promise<string[]> {
  const files = new Set<string>();
  const fragments: string[] = [];
  for (const filter of filters.length ? filters : patterns) {
    const path = resolve(cwd, filter);
    const info = await stat(path, { throwIfNoEntry: false });
    if (info?.isFile()) {
      files.add(path);
      continue;
    }
    const pattern = info?.isDirectory() ? patterns.map((entry) => join(filter, entry)) : filter;
    const matched = await addMatches(files, cwd, pattern);
    if (substring && !matched && !info) fragments.push(filter);
  }
  await addContaining(files, cwd, fragments, patterns);
  return [...files].toSorted();
}

/** Adds the files matching `patterns` whose path contains one of `fragments`. */
async function addContaining(
  files: Set<string>,
  cwd: string,
  fragments: readonly string[],
  patterns: readonly string[],
) {
  if (!fragments.length) return;
  for (const file of await discover(cwd, [], patterns)) {
    const path = relative(cwd, file);
    if (fragments.some((fragment) => path.includes(fragment))) files.add(file);
  }
}

/** Writes a module for a runner to preload; returns its URL and the removal of it. */
export async function writePreload(source: string) {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-test-'));
  const close = () => rm(dir, { recursive: true, force: true });
  const file = join(dir, 'preload.mjs');
  await writeFile(file, source).catch(async (error: unknown) => {
    await close().catch((cleanupError: unknown) => {
      throw new AggregateError([error, cleanupError], 'Writing a preload and its cleanup failed');
    });
    throw error;
  });
  return { preload: pathToFileURL(file).href, close };
}
