import { afterEach, describe, expect, it } from 'bun:test';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { embedded, EmbeddedError } from '../../../src/infrastructure/embedded';
import {
  embeddedDirectory,
  emptyDirectory,
  manifestEntry,
  removeDirectories,
} from './fixtures/directory';

const binary = new Uint8Array([0, 255, 1, 128]);
const assets = () =>
  embeddedDirectory({
    greeting: ['text', 'héllo'],
    schema: ['json', '{"a":[1]}'],
    blob: ['binary', binary],
  });

afterEach(removeDirectories);

describe('embedded files', () => {
  it('reads text, binary and JSON assets', async () => {
    const handle = embedded((await assets()).url);
    expect(await handle.file('greeting').text()).toBe('héllo');
    expect([...(await handle.file('blob').bytes())]).toEqual([...binary]);
    expect(await handle.file('schema').json()).toEqual({ a: [1] });
  });

  it('does not depend on the working directory', async () => {
    const { url } = await assets();
    const elsewhere = await emptyDirectory();
    const previous = process.cwd();
    process.chdir(elsewhere.path);
    try {
      expect(await embedded(url).file('greeting').text()).toBe('héllo');
    } finally {
      process.chdir(previous);
    }
  });

  it('resolves the default directory from the package that contains the module', async () => {
    // Missing or not, depending on whether the package was built: both errors name the manifest.
    await expect(embedded().file('absent').bytes()).rejects.toThrow(
      '/packages/tinfra/dist/embedded/manifest.json',
    );
  });

  it('does no I/O until an operation runs, and does not cache a failed manifest read', async () => {
    const { path, url } = await emptyDirectory();
    const handle = embedded(new URL('later/', url));
    const file = handle.file('greeting');
    handle.wasm('counter');
    await expect(file.text()).rejects.toMatchObject({ reason: 'manifest' });
    const later = await assets();
    await rename(later.path, join(path, 'later'));
    expect(await file.text()).toBe('héllo');
  });

  it('rejects an unknown id', async () => {
    const handle = embedded((await assets()).url);
    const failure = handle.file('nope').bytes();
    await expect(failure).rejects.toBeInstanceOf(EmbeddedError);
    await expect(failure).rejects.toMatchObject({ reason: 'unknown-asset', assetId: 'nope' });
  });

  it.each([
    ['is not JSON', '{'],
    ['has another version', JSON.stringify({ version: 2, assets: [] })],
    ['has an extra key', JSON.stringify({ version: 1, assets: [], extra: true })],
    [
      'has an extra asset key',
      JSON.stringify({ version: 1, assets: [{ ...manifestEntry('a', 'text', 'x'), mode: 1 }] }),
    ],
    [
      'names a file outside assets',
      JSON.stringify({
        version: 1,
        assets: [{ ...manifestEntry('a', 'text', 'x'), file: 'assets/../../secret' }],
      }),
    ],
  ])('rejects a manifest that %s', async (_, manifest) => {
    const { path, url } = await emptyDirectory();
    await writeFile(join(path, 'manifest.json'), manifest);
    const failure = embedded(url).file('a').bytes();
    await expect(failure).rejects.toMatchObject({ reason: 'manifest' });
  });

  it('rejects a missing file', async () => {
    const { path, url } = await assets();
    await rm(join(path, 'assets', 'greeting'));
    const failure = embedded(url).file('greeting').bytes();
    await expect(failure).rejects.toMatchObject({ reason: 'read', assetId: 'greeting' });
  });

  it.each([
    ['another size', 'hello!!!'],
    ['the same size', 'hxllo!'],
  ])('rejects content of %s on every read', async (_, content) => {
    const { path, url } = await assets();
    const file = embedded(url).file('greeting');
    await file.bytes();
    await writeFile(join(path, 'assets', 'greeting'), content);
    await expect(file.bytes()).rejects.toMatchObject({
      reason: 'integrity',
      assetId: 'greeting',
    });
  });

  it('rejects invalid UTF-8 and invalid JSON', async () => {
    const { url } = await embeddedDirectory({
      latin: ['text', new Uint8Array([0xff, 0xfe, 0xfd])],
      broken: ['json', '{'],
    });
    const handle = embedded(url);
    await expect(handle.file('latin').text()).rejects.toMatchObject({ reason: 'decode' });
    await expect(handle.file('broken').json()).rejects.toMatchObject({ reason: 'decode' });
  });

  it('rejects an already aborted read with its reason', async () => {
    const reason = new Error('stop');
    const file = embedded((await assets()).url).file('greeting');
    await expect(file.text({ signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
  });
});
