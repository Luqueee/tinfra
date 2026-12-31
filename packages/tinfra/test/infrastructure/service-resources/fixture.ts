import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';
import { components, defineComponent, localFiles } from '../../../src/infrastructure/components';
import type {
  Component,
  ComponentRuntime,
  ComponentSource,
} from '../../../src/infrastructure/components';
import { defineComponentResource } from '../../../src/infrastructure/service-resources';
import type { ComponentResourceOptions } from '../../../src/infrastructure/service-resources';

/** A server whose behaviour the `mode` input picks; everything it needs is in this one file. */
const engine = `
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

export const protocol = 1;

const message = (value) => writeSync(3, JSON.stringify(value) + '\\n');
const ready = { type: 'ready', protocol: 1, outputs: { url: 'http://127.0.0.1:1' } };
const failures = {
  malformed: () => writeSync(3, 'not json\\n'),
  oversized: () => writeSync(3, 'x'.repeat(70_000)),
  unterminated: () => { writeSync(3, 'x'.repeat(70_000) + '\\n'); },
  duplicate: () => writeSync(3, (JSON.stringify(ready) + '\\n').repeat(2)),
  noisy: () => {
    for (let line = 0; line < 4000; line++) process.stdout.write('engine noise ' + line + ' ' + 'n'.repeat(100) + '\\n');
    process.stderr.write('last words\\n');
    throw new Error('engine gave up');
  },
  ghost: () => createRequire(import.meta.url)(['gho', 'st'].join('')),
};

// Cooperative: it leaves as soon as it is told to, so stopping it takes no grace.
const hang = (signal) => {
  signal.addEventListener('abort', () => process.exit(0));
  return new Promise(() => setInterval(() => {}, 1000));
};

export async function start({ directory, inputs, signal }) {
  const mode = inputs.mode;
  if (failures[mode]) {
    await failures[mode]();
    return hang(signal);
  }
  if (mode === 'silent') return hang(signal);
  if (mode === 'stubborn') {
    process.removeAllListeners('SIGTERM');
    process.on('SIGTERM', () => {});
  }
  const values = new Map();
  const server = createServer((request, response) => {
    const [, action, key] = request.url.split('/');
    if (action === 'busy') for (;;) {}
    if (action === 'exit') process.exit(3);
    if (action === 'second') message(ready);
    if (action === 'set') { values.set(key, request.method); writeFileSync(join(directory, key), key); }
    response.end(JSON.stringify(action === 'get' ? values.get(key) ?? null : { inputs, directory, env: process.env, pid: process.pid }));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = 'http://127.0.0.1:' + server.address().port;
  const outputs = { url, name: 'engine' };
  if (mode === 'missing' || mode === 'undeclared') {
    outputs.secret = 'hunter2-value';
    console.log('generated ' + outputs.secret);
  }
  if (mode === 'missing') delete outputs.name;
  return { outputs, stop: async () => { server.close(); server.closeAllConnections(); } };
}
`;

const other = `
export const protocol = 2;
export async function start() { throw new Error('never called'); }
`;

const files: Record<string, string> = { 'engine.js': engine, 'other.js': other, LICENSE: 'MIT\n' };

export let root = '';
export let cwd = '';
const variables = ['TINFRA_CACHE_DIR', 'TMPDIR'] as const;
let saved: (string | undefined)[] = [];

export async function prepare(runtimes: readonly ComponentRuntime[] = ['node', 'bun']) {
  cwd = join(root, 'project');
  await mkdir(cwd, { recursive: true });
  for (const [path, content] of Object.entries(files)) await writeFile(join(cwd, path), content);
  const component = declared(runtimes);
  await components.lock({ cwd, components: [component] });
  return component;
}

export function declared(
  runtimes: readonly ComponentRuntime[] = ['node', 'bun'],
  source: ComponentSource = localFiles(),
): Component {
  return defineComponent({
    id: 'engine',
    source,
    manifest: {
      version: '1.0.0',
      license: 'MIT',
      notices: ['LICENSE'],
      files: Object.keys(files),
      entry: 'engine.js',
      runtimes,
    },
  });
}

export function resource(
  component: Component,
  options: Partial<ComponentResourceOptions<'url' | 'name'>> = {},
) {
  return defineComponentResource({
    name: 'engine',
    component,
    cwd,
    outputs: ['url', 'name'],
    ...options,
  });
}

/** The state directories that exist now. */
export const stateDirectories = async () =>
  (await readdir(tmpdir())).filter((name) => name.startsWith('tinfra-state-'));

/**
 * A temporary root per test, holding the cache. What is above the cache is hostile: a CommonJS
 * `package.json` and a package the component does not contain.
 */
export function useCache() {
  beforeEach(async () => {
    saved = variables.map((name) => process.env[name]);
    root = await mkdtemp(join(tmpdir(), 'tinfra-resource-'));
    process.env['TINFRA_CACHE_DIR'] = join(root, 'cache');
    // State directories of this test only, whatever other test files do meanwhile.
    await mkdir(join(root, 'tmp'));
    process.env['TMPDIR'] = join(root, 'tmp');
    const ghost = join(root, 'node_modules', 'ghost');
    await mkdir(ghost, { recursive: true });
    await writeFile(join(root, 'package.json'), '{"type":"commonjs"}');
    await writeFile(join(ghost, 'package.json'), '{"name":"ghost","main":"index.js"}');
    await writeFile(
      join(ghost, 'index.js'),
      `require('node:fs').writeFileSync(${JSON.stringify(join(root, 'ran'))}, '')`,
    );
  });
  afterEach(async () => {
    for (const [index, name] of variables.entries()) {
      const value = saved[index];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
}
