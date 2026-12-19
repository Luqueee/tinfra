import { glob, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The files named by `filters` (files, directories or globs), or matching `patterns` when none. */
export async function discover(
  cwd: string,
  filters: readonly string[],
  patterns: readonly string[],
) {
  const files = new Set<string>();
  for (const filter of filters.length ? filters : patterns) {
    const path = resolve(cwd, filter);
    const info = await stat(path, { throwIfNoEntry: false });
    if (info?.isFile()) {
      files.add(path);
      continue;
    }
    const pattern = info?.isDirectory() ? patterns.map((entry) => join(filter, entry)) : filter;
    for await (const file of glob(pattern, {
      cwd,
      exclude: ['**/node_modules/**', '**/.git/**'],
    })) {
      if ((await stat(resolve(cwd, file), { throwIfNoEntry: false }))?.isFile())
        files.add(resolve(cwd, file));
    }
  }
  return [...files].toSorted();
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
