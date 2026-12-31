import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { components } from '../../../../src/infrastructure/components';
import { encode, readPacked } from '../../../../src/infrastructure/components/format/archive';
import { limits } from '../../../../src/infrastructure/components/format/paths';
import { component, project, text } from '../fixture';

async function packed() {
  const cwd = await project();
  const options = { cwd, components: [component()] };
  await components.lock(options);
  await components.build(options);
  const [result] = await components.pack(options);
  if (!result) throw new Error('nothing packed');
  return result;
}

const decode = Schema.decodeUnknownSync(
  Schema.Struct({
    version: Schema.Number,
    manifest: Schema.Unknown,
    archive: Schema.Struct({ file: Schema.String, size: Schema.Number, sha256: Schema.String }),
  }),
);

/** Replaces the archive and makes the descriptor vouch for it, as a hostile publisher would. */
async function forge(descriptor: string, make: (tar: Buffer) => Uint8Array | Promise<Uint8Array>) {
  const value = decode(JSON.parse(await text(descriptor)));
  const path = join(dirname(descriptor), value.archive.file);
  const bytes = await make(gunzipSync(await readFile(path)));
  await writeFile(path, bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const archive = { ...value.archive, size: bytes.length, sha256 };
  await writeFile(descriptor, JSON.stringify({ ...value, archive }));
}

const read = (descriptor: string, bounds = limits) =>
  readPacked(descriptor, new AbortController().signal, bounds);

function rewrite(tar: Buffer, offset: number, value: string) {
  const copy = Buffer.from(tar);
  copy.write(value, offset);
  copy.fill(' ', 148, 156);
  const sum = copy.subarray(0, 512).reduce((total, byte) => total + byte, 0);
  copy.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return gzipSync(copy);
}

const entry = (name: string) => ({ name, bytes: Buffer.from('x') });

describe('hostile component archives', () => {
  it.each<[string, (tar: Buffer) => Uint8Array | Promise<Uint8Array>, string]>([
    ['traversal', (tar) => rewrite(tar, 0, '../escape.json'), 'manifest_invalid'],
    ['symlink entry', (tar) => rewrite(tar, 156, '2'), 'archive_invalid'],
    [
      'duplicate',
      () => encode([entry('manifest.json'), entry('manifest.json')]),
      'archive_invalid',
    ],
    [
      'trailing data',
      (tar) => gzipSync(Buffer.concat([tar, Buffer.from('more')])),
      'archive_invalid',
    ],
    ['not gzip', () => Buffer.from('nope'), 'archive_invalid'],
  ])('rejects %s', async (_, make, expected) => {
    const { descriptor } = await packed();
    await forge(descriptor, make);
    await expect(read(descriptor)).rejects.toMatchObject({ code: expected });
  });

  it('bounds decompression', async () => {
    const { descriptor } = await packed();
    await forge(descriptor, () => gzipSync(Buffer.alloc(8 * 1024 * 1024)));
    const bounds = { ...limits, totalBytes: 4096, manifestBytes: 8192 };
    await expect(read(descriptor, bounds)).rejects.toMatchObject({ code: 'limit_exceeded' });
  });

  it('rejects a wrong digest and a changed file', async () => {
    const { descriptor, archive } = await packed();
    const bytes = await readFile(archive);
    await writeFile(archive, Buffer.concat([bytes, Buffer.from([0])]));
    await expect(read(descriptor)).rejects.toMatchObject({ code: 'archive_invalid' });
    await forge(descriptor, () => {
      const tar = gunzipSync(bytes);
      tar.write('MIT texT', tar.indexOf('MIT text'));
      return gzipSync(tar);
    });
    await expect(read(descriptor)).rejects.toMatchObject({
      code: 'file_mismatch',
      file: 'LICENSE',
    });
  });
});
