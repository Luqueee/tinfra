/** The native analyzer and the WebAssembly one, each through the real TypeScript host. */
import { execFile, execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Loader from '../../../../../src/infrastructure/embedded';
import { httpMethods } from '../../../../../src/sources/core';
import type { GoSourceOptions } from '../../../../../src/sources/go/helper/model';
import {
  embeddedDirectory,
  removeDirectories,
} from '../../../../infrastructure/embedded/fixtures/directory';
import { packaged } from './stub';

vi.mock('../../../../../src/infrastructure/embedded', async (importOriginal) => {
  const actual = await importOriginal<typeof Loader>();
  const { redirected } = await import('./stub');
  return { ...actual, embedded: redirected(actual.embedded) };
});

// Imported after the mock: the host takes its default asset handle while it is loaded.
const { runAnalyzer } = await import('../../../../../src/sources/go/helper/run-analyzer');

const execute = promisify(execFile);
const analyzer = fileURLToPath(new URL('../../../../../analyzer/', import.meta.url));
const projects = fileURLToPath(
  new URL('../../../../../../../tests/projects/methods/', import.meta.url),
);
const testdata = join(analyzer, 'test/gin/testdata');
const fixtures = readdirSync(testdata).filter((name) => name.endsWith('.txtar'));

let temp: string;
let native: string;

beforeAll(async () => {
  temp = await realpath(await mkdtemp(join(tmpdir(), 'tinfra-wasm-parity-')));
  native = join(temp, 'analyzer');
  const main = './cmd/tinfra-go-discovery';
  const env = { ...process.env, GOTOOLCHAIN: 'local', GOFLAGS: '', GOWORK: 'off' };
  await execute('go', ['build', '-mod=readonly', '-o', native, main], { cwd: analyzer, env });
  const wasm = join(temp, 'analyzer.wasm');
  await execute(
    'go',
    ['build', '-mod=readonly', '-trimpath', '-buildvcs=false', '-ldflags=-s -w', '-o', wasm, main],
    { cwd: analyzer, env: { ...env, GOOS: 'js', GOARCH: 'wasm' } },
  );
  const goRoot = execFileSync('go', ['env', 'GOROOT'], { env, encoding: 'utf8' }).trim();
  const { url } = await embeddedDirectory({
    'go-discovery-wasm': ['wasm', await readFile(wasm)],
    'go-discovery-runtime': ['text', await readFile(join(goRoot, 'lib/wasm/wasm_exec.js'))],
    'go-discovery-worker': ['text', await readFile(join(analyzer, 'wasm/worker.js'))],
  });
  packaged.directory = url;
  // A cold build cache takes longer to compile Gin and Fiber than an analysis is allowed to run.
  // Run the analyzer itself, without that limit: its `go list` settings decide the cache keys.
  for (const framework of ['gin', 'fiber'])
    await execute(native, [
      framework,
      join(projects, `${framework}-app`),
      'get',
      'GET',
      '/users/:id',
    ]);
}, 300_000);

afterAll(async () => {
  delete packaged.directory;
  await rm(temp, { recursive: true, force: true });
  await removeDirectories();
});

interface Case {
  readonly root: string;
  readonly operations: GoSourceOptions['operations'];
  readonly framework?: string;
}

const outcome = (
  { root, operations, framework = 'gin' }: Case,
  executable?: string,
  signal = new AbortController().signal,
) =>
  runAnalyzer(
    framework,
    { root, operations, ...(executable === undefined ? {} : { analyzer: executable }) },
    signal,
    (message) => new Error(message),
  ).then(
    (report) => ({ report }),
    (error: Error) => ({ error: error.message }),
  );

async function compare(input: Case) {
  const [expected, actual] = await Promise.all([outcome(input, native), outcome(input)]);
  expect(actual).toEqual(expected);
  return expected;
}

/** Writes a txtar fixture next to the stand-in Gin module, as the Go tests do. */
async function materialize(name: string, root: string): Promise<Case> {
  const archive = await readFile(join(testdata, name), 'utf8');
  const parts = archive.split(/^-- (.+) --\n/m).slice(1);
  await cp(join(testdata, 'gin'), join(root, 'gin'), { recursive: true });
  await writeFile(
    join(root, 'go.mod'),
    'module example.test/app\n\ngo 1.25\n\nrequire github.com/gin-gonic/gin v0.0.0\n\nreplace github.com/gin-gonic/gin => ./gin\n',
  );
  let selections = '';
  for (let index = 0; index < parts.length; index += 2) {
    const [file = '', data = ''] = parts.slice(index, index + 2);
    if (file === 'selections') selections = data;
    else if (file !== 'want.json' && file !== 'error') {
      await mkdir(dirname(join(root, file)), { recursive: true });
      await writeFile(join(root, file), data);
    }
  }
  const operations = selections
    .trim()
    .split('\n')
    .map((line) => {
      const [id = '', verb, path = ''] = line.split(' ');
      const method = httpMethods.find((known) => known === verb);
      if (!method) throw new Error(`${name}: unknown method in "${line}"`);
      return { id, method, path };
    });
  return { root, operations };
}

describe('native and WebAssembly analyzers agree', () => {
  it.each(fixtures)(
    'on %s',
    async (name) => {
      await compare(await materialize(name, join(temp, name)));
    },
    60_000,
  );

  it.each([
    ['gin', 'gin-app'],
    ['fiber', 'fiber-app'],
  ])(
    'on a %s application',
    async (framework, app) => {
      const result = await compare({
        framework,
        root: join(projects, app),
        operations: [
          { id: 'get', method: 'GET', path: '/users/:id' },
          { id: 'change', method: 'PUT', path: '/users/:id' },
        ],
      });
      expect(result).toHaveProperty('report');
    },
    120_000,
  );

  it('on paths with spaces and Unicode', async () => {
    const root = join(temp, 'with space', 'ünï 路径', 'app');
    await mkdir(root, { recursive: true });
    expect(await compare(await materialize('basic.txtar', root))).toHaveProperty('report');
  }, 60_000);

  it('on concurrent analyses', async () => {
    const inputs = await Promise.all(
      ['basic.txtar', 'groups.txtar', 'albums.txtar', 'missing_route.txtar'].map((name) =>
        materialize(name, join(temp, `concurrent-${name}`)),
      ),
    );
    await Promise.all([...inputs, ...inputs].map(compare));
  }, 60_000);

  it.each([
    ['a broken go.mod', { 'go.mod': 'module x\n\nrequire (\n' }],
    ['a newer Go version', { 'go.mod': 'module x\n\ngo 1.99\n' }],
    ['no go.mod', { 'main.go': 'package main\n\nfunc main() {}\n' }],
    ['a type error', { 'go.mod': 'module x\n', 'main.go': 'package main\nvar x int = "s"\n' }],
    ['a syntax error', { 'go.mod': 'module x\n', 'main.go': 'package main\nfunc (\n' }],
    ['a library', { 'go.mod': 'module x\n', 'lib.go': 'package x\n' }],
    ['an unknown import', { 'go.mod': 'module x\n', 'main.go': 'package main\nimport "a.b/c"\n' }],
  ])(
    'on %s',
    async (name, files) => {
      const root = join(temp, name);
      await mkdir(root);
      for (const [file, data] of Object.entries(files)) await writeFile(join(root, file), data);
      const operations = [{ id: 'a', method: 'GET' as const, path: '/a' }];
      expect(await compare({ root, operations })).toHaveProperty('error');
    },
    60_000,
  );

  it('on a missing root, a file as root and a missing Go', async () => {
    const operations = [{ id: 'a', method: 'GET' as const, path: '/a' }];
    await writeFile(join(temp, 'file'), '');
    await compare({ root: join(temp, 'absent', 'deep'), operations });
    await compare({ root: join(temp, 'file'), operations });
    const input = await materialize('basic.txtar', join(temp, 'no-go'));
    const path = process.env.PATH;
    process.env.PATH = temp;
    try {
      expect(JSON.stringify(await compare(input))).toContain('on PATH');
    } finally {
      process.env.PATH = path;
    }
  }, 60_000);

  it('can be aborted at any point of an analysis', async () => {
    const input = await materialize('albums.txtar', join(temp, 'abort'));
    const expected = await outcome(input);
    // Real delays on purpose: they cut the real analyzer at different stages of its work.
    for (const delay of [0, 10, 30, 60, 100, 200]) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), delay);
      const started = performance.now();
      const actual = await outcome(input, undefined, controller.signal);
      clearTimeout(timer);
      if ('error' in actual) expect(actual.error).toBe('The operation was aborted');
      else expect(actual).toEqual(expected);
      expect(performance.now() - started).toBeLessThan(5000);
    }
  }, 60_000);
});
