import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

function typecheck(consumer: string, root: string) {
  writeFileSync(
    join(consumer, 'check.ts'),
    `
import { playwright, puppeteer } from 'tinfra/engines';
import { web } from 'tinfra/protocols';
import type { WebDriver } from 'tinfra/adapters';
const a: WebDriver = playwright();
const b: WebDriver = puppeteer();
async function check() {
  const native: unknown = (await (await web.launch(a)).page({baseUrl: 'http://fixture.test'})).native;
  return [native, b];
}
void check;
`,
  );
  execFileSync(
    'node',
    [
      join(root, 'node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--module',
      'nodenext',
      '--moduleResolution',
      'nodenext',
      '--target',
      'esnext',
      join(consumer, 'check.ts'),
    ],
    { cwd: consumer, stdio: 'pipe' },
  );
}

function packWorkspace(directory: string, archive: string) {
  execFileSync('bun', ['pm', 'pack', '--filename', archive, '--ignore-scripts'], {
    cwd: directory,
    stdio: 'pipe',
  });
  return archive;
}

// Run against a packed, installed consumer, outside the workspace's node_modules tree.
it('loads SDKs lazily and reports explicit prerequisites without downloading', () => {
  const root = resolve(import.meta.dirname, '../../../../../..');
  const temp = mkdtempSync(join(tmpdir(), 'tinfra-web-consumer-'));
  try {
    const library = packWorkspace(join(root, 'packages/tinfra'), join(temp, 'tinfra.tgz'));
    const consumer = join(temp, 'consumer');
    const browsers = join(temp, 'browsers');
    mkdirSync(consumer);
    mkdirSync(browsers);
    writeFileSync(
      join(consumer, 'package.json'),
      JSON.stringify({ private: true, type: 'module' }),
    );
    execFileSync(
      'npm',
      ['install', '--ignore-scripts', '--no-audit', '--no-fund', library, '@types/node@26.6.11'],
      {
        cwd: consumer,
        stdio: 'pipe',
        env: { ...process.env, npm_config_cache: join(temp, 'npm-cache') },
      },
    );
    typecheck(consumer, root);
    const loader = join(consumer, 'missing-sdk.mjs');
    writeFileSync(
      loader,
      `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'playwright-core' || specifier === 'puppeteer-core') {
    const error = new Error('Cannot find package ' + specifier);
    error.code = 'ERR_MODULE_NOT_FOUND';
    throw error;
  }
  return nextResolve(specifier, context);
}
`,
    );
    const script = join(consumer, 'check.mjs');
    writeFileSync(
      script,
      `
import assert from 'node:assert/strict';
// Importing the web entry point must not evaluate either SDK, even when both are missing.
const {playwright, puppeteer} = await import('tinfra/engines');
playwright();
puppeteer();
const signal = new AbortController().signal;
if (process.argv[2] === 'corrupt') {
  await assert.rejects(playwright().launch({}, {signal}), /playwright-core.*repair your Tinfra installation/i);
  await assert.rejects(puppeteer().launch({}, {signal}), /puppeteer-core.*repair your Tinfra installation/i);
} else {
  await assert.rejects(playwright().launch({browser: 'firefox'}, {signal}), /npx playwright-core install firefox/i);
  await assert.rejects(playwright().launch({browser: 'webkit'}, {signal}), /npx playwright-core install webkit/i);
  await assert.rejects(puppeteer().launch({}, {signal}), /invalid PUPPETEER_EXECUTABLE_PATH/i);
  await assert.rejects(puppeteer().launch({browser: 'firefox'}, {signal}), /supports Chromium only/i);
}
`,
    );
    const node = (mode: string) =>
      execFileSync(
        'node',
        [...(mode === 'corrupt' ? ['--experimental-loader', loader] : []), script, mode],
        {
          cwd: consumer,
          env: {
            ...process.env,
            PLAYWRIGHT_BROWSERS_PATH: browsers,
            PUPPETEER_EXECUTABLE_PATH: join(browsers, 'missing-chromium'),
            PUPPETEER_CACHE_DIR: browsers,
            XDG_CACHE_HOME: join(temp, 'cache'),
          },
          stdio: 'pipe',
        },
      );
    node('corrupt');
    node('browser');
    expect(readdirSync(browsers)).toEqual([]);
    expect(existsSync(join(temp, 'cache', 'tinfra', 'chromium'))).toBe(false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}, 90_000);
