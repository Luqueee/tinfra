import { processLauncher } from '../process';

const scripts = 'js,cjs,mjs,ts,cts,mts';

/** `node --test`. */
export const node = processLauncher({
  name: 'node:test',
  label: 'node --test',
  command: process.execPath,
  // Under Bun, `execPath` is Bun: run the Node on the PATH.
  ...(process.versions['bun'] ? { bin: 'node' } : {}),
  args: (files, preloads) => [
    ...preloads.flatMap((preload) => ['--import', preload]),
    '--test',
    ...files,
  ],
  patterns: [`**/{test,test-*,*.test,*-test,*_test}.{${scripts}}`, `**/test/**/*.{${scripts}}`],
});
