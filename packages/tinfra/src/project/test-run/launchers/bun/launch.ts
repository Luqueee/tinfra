import { fileURLToPath } from 'node:url';
import { processLauncher } from '../process';

// Runs inside Bun: serves the sources with the inferred needs, like the loader of `node:test`.
const loader = `
import { readFileSync } from 'node:fs';
const changes = JSON.parse(readFileSync(new URL('./plan.json', import.meta.url), 'utf8'));
const loaders = { js: 'js', cjs: 'js', mjs: 'js', jsx: 'jsx', ts: 'ts', cts: 'ts', mts: 'ts', tsx: 'tsx' };
Bun.plugin({
  name: 'tinfra:infer-needs',
  setup(build) {
    build.onLoad({ filter: /\\.[cm]?[jt]sx?$/ }, ({ path }) => {
      if (!Object.hasOwn(changes, path)) return undefined;
      return { contents: changes[path], loader: loaders[path.slice(path.lastIndexOf('.') + 1)] };
    });
  },
});
`;

/** `bun test`, with one module registry per file as the `Runner` port requires. */
export const bun = processLauncher({
  name: 'bun:test',
  label: 'bun test',
  command: 'bun',
  args: (files, preloads) => [
    'test',
    '--isolate',
    ...preloads.flatMap((preload) => ['--preload', fileURLToPath(preload)]),
    ...files,
  ],
  preloadsConnection: true,
  patterns: ['**/*{.,_}{test,spec}.{js,cjs,mjs,ts,cts,mts,tsx,jsx}'],
  substringFilters: true,
  loader,
  bin: 'bun',
});
