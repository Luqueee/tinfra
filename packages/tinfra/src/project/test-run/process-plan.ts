import { glob, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inferNeeds } from './infer-needs';

const nodePatterns = [
  '**/{test,test-*,*.test,*-test,*_test}.{js,cjs,mjs,ts,cts,mts}',
  '**/test/**/*.{js,cjs,mjs,ts,cts,mts}',
];

// What `bun test` discovers by default.
const bunPatterns = ['**/*{.test,_test,.spec,_spec}.{js,jsx,cjs,mjs,ts,tsx,cts,mts}'];

async function testFiles(cwd: string, filters: readonly string[], patterns: readonly string[]) {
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

export async function readPlan(files: readonly string[]) {
  if (files.length === 0) throw new Error('No test files found for Tinfra dependency inference');
  const needs = new Set<string>();
  const changes = new Map<string, string>();
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const result = inferNeeds(source, file);
    for (const name of result.needs) needs.add(name);
    if (result.code !== source) changes.set(file, result.code);
  }
  return { needs: [...needs], changes };
}

/** Writes the sources `inferNeeds` rewrote and a preload that serves them, in a directory to remove with `close`. */
async function planPreload(
  files: readonly string[],
  loader: { readonly name: string; readonly source: string },
) {
  const { needs, changes } = await readPlan(files);
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-test-'));
  const plan = join(dir, 'plan.json');
  const preload = join(dir, loader.name);
  const close = () => rm(dir, { recursive: true, force: true });
  await writeFile(plan, JSON.stringify(Object.fromEntries(changes)))
    .then(() => writeFile(preload, loader.source))
    .catch(async (error: unknown) => {
      await close().catch((cleanupError: unknown) => {
        throw new AggregateError([error, cleanupError], 'Test planning and cleanup failed');
      });
      throw error;
    });
  return { files, needs, preload, close };
}

export async function planNodeTests(cwd: string, filters: readonly string[]) {
  const files = await testFiles(cwd, filters, nodePatterns);
  const plan = await planPreload(files, { name: 'loader.mjs', source: nodeLoader });
  return { ...plan, preload: pathToFileURL(plan.preload).href };
}

export async function planBunTests(cwd: string, filters: readonly string[]) {
  const files = await testFiles(cwd, filters, bunPatterns);
  return planPreload(files, { name: 'loader.mjs', source: bunLoader });
}

const nodeLoader = `
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const changes = JSON.parse(readFileSync(new URL('./plan.json', import.meta.url), 'utf8'));
registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (!url.startsWith('file:')) return result;
    const file = fileURLToPath(url);
    if (!Object.hasOwn(changes, file)) return result;
    return { ...result, source: changes[file] };
  },
});
`;

// Bun serves the rewritten source of the files `inferNeeds` changed and loads the rest as usual.
// `onLoad` must return a result, so the filter matches only the changed files.
const bunLoader = `
import { plugin } from 'bun';
import { readFileSync } from 'node:fs';
const changes = JSON.parse(readFileSync(new URL('./plan.json', import.meta.url), 'utf8'));
const loaders = { ts: 'ts', mts: 'ts', cts: 'ts', tsx: 'tsx', js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx' };
const escape = (path) => path.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
const files = Object.keys(changes);
if (files.length) plugin({
  name: 'tinfra:infer-needs',
  setup(build) {
    build.onLoad({ filter: new RegExp('^(' + files.map(escape).join('|') + ')$') }, ({ path }) => ({
      contents: changes[path],
      loader: loaders[path.slice(path.lastIndexOf('.') + 1)],
    }));
  },
});
`;
