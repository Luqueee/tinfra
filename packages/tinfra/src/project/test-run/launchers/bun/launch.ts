import { fileURLToPath } from 'node:url';
import { defaultTestTimeoutMs } from '../model';
import { processLauncher } from '../process';

/** `bun test`, with one module registry per file as the `Runner` port requires. */
export const bun = processLauncher({
  name: 'bun:test',
  label: 'bun test',
  command: 'bun',
  args: (files, preloads) => [
    'test',
    '--isolate',
    // `setDefaultTimeout` and the limit of a test still win; Bun reads none from `bunfig.toml`.
    `--timeout=${defaultTestTimeoutMs}`,
    ...preloads.flatMap((preload) => ['--preload', fileURLToPath(preload)]),
    ...files,
  ],
  preloadsConnection: true,
  patterns: ['**/*{.,_}{test,spec}.{js,cjs,mjs,ts,cts,mts,tsx,jsx}'],
  substringFilters: true,
  bin: 'bun',
});
