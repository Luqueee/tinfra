import { processLauncher } from '../process';

const scripts = 'js,cjs,mjs,ts,cts,mts';

// Serves the sources with the inferred needs.
const loader = `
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

/** `node --test`. */
export const node = processLauncher({
  name: 'node:test',
  label: 'node --test',
  command: process.execPath,
  // Under Bun, `execPath` is Bun, which lacks `registerHooks`: run the Node on the PATH.
  ...(process.versions['bun'] ? { bin: 'node' } : {}),
  args: (files, preloads) => [
    ...preloads.flatMap((preload) => ['--import', preload]),
    '--test',
    ...files,
  ],
  patterns: [`**/{test,test-*,*.test,*-test,*_test}.{${scripts}}`, `**/test/**/*.{${scripts}}`],
  loader,
});
