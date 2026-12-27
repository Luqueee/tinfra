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

/**
 * Writes `loader` next to `plan.json`, which holds the inferred source changes it reads; returns
 * the loader's URL and the removal of the directory.
 */
export async function writeLoader(loader: string, changes: ReadonlyMap<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-test-'));
  const close = () => rm(dir, { recursive: true, force: true });
  const file = join(dir, 'loader.mjs');
  await writeFile(join(dir, 'plan.json'), JSON.stringify(Object.fromEntries(changes)))
    .then(() => writeFile(file, loader))
    .catch(async (error: unknown) => {
      await close().catch((cleanupError: unknown) => {
        throw new AggregateError([error, cleanupError], 'Test planning and cleanup failed');
      });
      throw error;
    });
  return { preload: pathToFileURL(file).href, close };
}
