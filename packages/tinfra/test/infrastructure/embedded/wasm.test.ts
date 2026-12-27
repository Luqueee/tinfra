import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { embedded } from '../../../src/infrastructure/embedded';
import { embeddedDirectory, removeDirectories } from './fixtures/directory';

type Counter = WebAssembly.Exports & {
  increment(): number;
  read(): number;
  reset(): void;
  trap(): void;
};

/** `(module (func unreachable) (start 0))` */
const startTrap = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 8, 1, 0, 10, 5, 1, 3, 0, 0, 11,
]);

/** `(module (import "env" "f" (func)) (start 0))` */
const startImport = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0, 8, 1, 0,
]);

async function handle() {
  const counter = await readFile(new URL('./fixtures/counter.wasm', import.meta.url));
  const { url } = await embeddedDirectory({
    counter: ['wasm', counter],
    trapping: ['wasm', startTrap],
    calling: ['wasm', startImport],
    invalid: ['wasm', 'not wasm'],
    greeting: ['text', 'hello'],
  });
  return embedded(url);
}

const host = (record: (value: number) => void = () => {}) => ({ host: { record } });
const isCounter = (exports: WebAssembly.Exports): exports is Counter =>
  ['increment', 'read', 'reset', 'trap'].every((name) => typeof exports[name] === 'function');

function exported(instance: WebAssembly.Instance) {
  if (!isCounter(instance.exports)) throw new Error('not the counter fixture');
  return instance.exports;
}

function notANumber(): never {
  throw new TypeError('not a number');
}

afterEach(removeDirectories);

describe('embedded WebAssembly', () => {
  it('creates instances with independent state from one compilation', async () => {
    const wasm = (await handle()).wasm('counter');
    const recorded: number[] = [];
    const imports = host((value) => recorded.push(value));
    const first = exported(await wasm.instantiate({ imports }));
    const second = exported(await wasm.instantiate({ imports }));
    expect([first.increment(), first.increment()]).toEqual([1, 2]);
    expect(second.read()).toBe(0);
    expect(recorded).toEqual([1, 2]);
    first.reset();
    expect(first.read()).toBe(0);
    expect(() => first.trap()).toThrow(WebAssembly.RuntimeError);
  });

  it('shares one compilation between concurrent and later requests', async () => {
    const assets = await handle();
    const compile = spyOn(WebAssembly, 'compile');
    try {
      const [first, second] = await Promise.all([
        assets.wasm('counter').compile(),
        assets.wasm('counter').compile(),
      ]);
      expect(second).toBe(first);
      expect(await assets.wasm('counter').compile()).toBe(first);
      expect(compile).toHaveBeenCalledTimes(1);
    } finally {
      compile.mockRestore();
    }
  });

  it('attempts a failed compilation again', async () => {
    const wasm = (await handle()).wasm('counter');
    const compile = spyOn(WebAssembly, 'compile').mockRejectedValueOnce(
      new WebAssembly.CompileError('transient'),
    );
    try {
      await expect(wasm.compile()).rejects.toMatchObject({ reason: 'compile' });
      expect(await wasm.compile()).toBeInstanceOf(WebAssembly.Module);
    } finally {
      compile.mockRestore();
    }
  });

  it('rejects invalid bytes and non-wasm assets', async () => {
    const assets = await handle();
    await expect(assets.wasm('invalid').compile()).rejects.toMatchObject({
      reason: 'compile',
      assetId: 'invalid',
    });
    await expect(assets.wasm('greeting').instantiate()).rejects.toMatchObject({
      reason: 'kind',
      assetId: 'greeting',
    });
  });

  it('rejects missing and wrong-type imports, then accepts correct ones', async () => {
    const wasm = (await handle()).wasm('counter');
    await expect(wasm.instantiate()).rejects.toMatchObject({ reason: 'link' });
    await expect(wasm.instantiate()).rejects.toThrow('host.record');
    await expect(wasm.instantiate({ imports: { host: {} } })).rejects.toMatchObject({
      reason: 'link',
    });
    const wrong = { host: { record: 1 } };
    await expect(wasm.instantiate({ imports: wrong })).rejects.toMatchObject({ reason: 'link' });
    expect(await wasm.instantiate({ imports: host() })).toBeInstanceOf(WebAssembly.Instance);
  });

  it('reports a trap in the start function', async () => {
    const failure = (await handle()).wasm('trapping').instantiate();
    await expect(failure).rejects.toMatchObject({ reason: 'start' });
    await expect(failure).rejects.toHaveProperty('cause.name', 'RuntimeError');
  });

  it('does not report a TypeError from the start function as a link failure', async () => {
    const wasm = (await handle()).wasm('calling');
    await expect(wasm.instantiate({ imports: { env: { f: notANumber } } })).rejects.toMatchObject({
      reason: 'start',
    });
  });

  it('rejects an already aborted request before any work', async () => {
    const wasm = (await handle()).wasm('counter');
    const compile = spyOn(WebAssembly, 'compile');
    try {
      const reason = new Error('stop');
      const signal = AbortSignal.abort(reason);
      await expect(wasm.compile({ signal })).rejects.toBe(reason);
      await expect(wasm.instantiate({ imports: host(), signal })).rejects.toBe(reason);
      expect(compile).not.toHaveBeenCalled();
    } finally {
      compile.mockRestore();
    }
  });

  it('lets one waiter abort without failing the other', async () => {
    const wasm = (await handle()).wasm('counter');
    const controller = new AbortController();
    const reason = new Error('stop');
    const aborted = wasm.compile({ signal: controller.signal });
    const waiting = wasm.compile();
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    expect(await waiting).toBeInstanceOf(WebAssembly.Module);
  });
});
