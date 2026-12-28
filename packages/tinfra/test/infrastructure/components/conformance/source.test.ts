import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  localFiles,
  runComponentSourceConformance,
} from '../../../../src/infrastructure/components';
import { sourceChecks } from '../../../../src/infrastructure/components/conformance/source';
import type { ComponentSource } from '../../../../src/infrastructure/components';

let cwd = '';
const bytes = new Uint8Array(200_000).map((_, index) => index % 251);
const options = () => ({
  cwd,
  bytes,
  artifact: { name: 'data.bin' },
  missing: { name: 'none.bin' },
});

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'conformance-source-'));
  await writeFile(join(cwd, 'data.bin'), bytes);
});
afterAll(() => rm(cwd, { recursive: true, force: true }));

const source = (
  pull: (controller: ReadableStreamDefaultController<Uint8Array>) => void | Promise<void>,
): ComponentSource => ({
  fetch: () => Promise.resolve(new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 })),
});

describe('component source conformance', () => {
  it('passes localFiles', async () => {
    for (const check of runComponentSourceConformance(localFiles(), options())) await check.run();
  });

  it('fails a source that serves other bytes, anything missing and ignores the signal', async () => {
    const wrong = source((controller) => {
      controller.enqueue(new Uint8Array([1]));
      controller.close();
    });
    for (const check of sourceChecks(wrong, options(), 50).slice(0, 4))
      await expect(check.run(), check.name).rejects.toThrow();
  });

  it('fails a source whose stream stalls after the abort', async () => {
    let pulls = 0;
    const stalling = source((controller) => {
      if (pulls++ === 0) return controller.enqueue(new Uint8Array([1]));
      return new Promise<void>(() => {});
    });
    await expect(sourceChecks(stalling, options(), 50).at(-1)?.run()).rejects.toThrow(
      'neither ended nor errored',
    );
  });
});
