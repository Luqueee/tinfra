import { fileURLToPath } from 'node:url';
import { processLauncher } from '../process';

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
  bin: 'bun',
});
