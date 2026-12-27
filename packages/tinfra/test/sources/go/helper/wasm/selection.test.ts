import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type * as Loader from '../../../../../src/infrastructure/embedded';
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
const { ginSourceAdapter, fiberSourceAdapter } = await import('../../../../../src/sources/go');

// Says which analyzer ran; the `spin` operation instead runs on, writing to the file its path names.
const runtime = `
globalThis.Go = class {
  importObject = {};
  async run() {
    const [framework, , id, , file] = globalThis.tinfraRequest.args;
    if (id !== 'spin') {
      globalThis.tinfraResponse = { error: 'ran the WebAssembly ' + framework + ' analyzer' };
      return;
    }
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (;;) {
      globalThis.fs.appendFileSync(file, '.');
      Atomics.wait(pause, 0, 0, 5);
    }
  }
};`;

let root: string;
const operations = [{ id: 'list', method: 'GET' as const, path: '/list' }];
const context = () => ({ cwd: root, signal: new AbortController().signal });

async function assets(extra: string) {
  const { url } = await embeddedDirectory({
    'go-discovery-wasm': ['wasm', new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])],
    'go-discovery-runtime': ['text', runtime + extra],
    'go-discovery-worker': [
      'text',
      await readFile(new URL('../../../../../analyzer/wasm/worker.js', import.meta.url), 'utf8'),
    ],
  });
  packaged.directory = url;
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'tinfra-wasm-selection-')));
  await writeFile(join(root, 'go.mod'), 'module example.test/app\n\ngo 1.25\n');
  await writeFile(join(root, 'main.go'), 'package main\n\nfunc main() {}\n');
  await assets('');
});

afterAll(async () => {
  delete packaged.directory;
  await rm(root, { recursive: true, force: true });
  await removeDirectories();
});

it.each([
  ['gin', ginSourceAdapter],
  ['fiber', fiberSourceAdapter],
] as const)('runs %s discovery with the packaged analyzer', async (kind, adapter) => {
  await expect(adapter.discover({ kind, root, operations }, context())).rejects.toThrow(
    `ran the WebAssembly ${kind} analyzer`,
  );
});

it.each([
  ['gin', ginSourceAdapter],
  ['fiber', fiberSourceAdapter],
] as const)('cancels %s discovery through its context, sparing others', async (kind, adapter) => {
  const beat = join(root, `beat-${kind}`);
  const controller = new AbortController();
  const source = { kind, root, operations: [{ id: 'spin', method: 'GET' as const, path: beat }] };
  const cancelled = adapter.discover(source, { cwd: root, signal: controller.signal });
  cancelled.catch(() => {});
  const concurrent = adapter.discover({ kind, root, operations }, context());
  concurrent.catch(() => {});
  // Real time: the worker thread writes the file and signals nothing else.
  while (!existsSync(beat)) await new Promise((resolve) => setTimeout(resolve, 5));
  controller.abort();
  await expect(cancelled).rejects.toThrow('The operation was aborted');
  await expect(concurrent).rejects.toThrow(`ran the WebAssembly ${kind} analyzer`);
});

it('fingerprints the packaged analyzer apart from a native one', async () => {
  const source = { kind: 'gin', root, operations };
  const native = await ginSourceAdapter.fingerprint(
    { ...source, analyzer: process.execPath },
    context(),
  );
  const wasm = await ginSourceAdapter.fingerprint(source, context());
  expect(wasm).toBeDefined();
  expect(wasm).not.toBe(native);
  expect(await ginSourceAdapter.fingerprint(source, context())).toBe(wasm);
  await assets('// changed');
  expect(await ginSourceAdapter.fingerprint(source, context())).not.toBe(wasm);
});
