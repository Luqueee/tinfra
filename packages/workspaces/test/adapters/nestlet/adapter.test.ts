import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { nestlet } from '../../../src';

let directory = '';
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'tinfra-nestlet-'));
});
afterEach(() => rm(directory, { recursive: true, force: true }));

async function file(contents: string): Promise<string> {
  const path = join(directory, 'input.json');
  await writeFile(path, contents);
  return path;
}

it('reads nothing until a workspace starts', () => {
  expect(nestlet(join(directory, 'missing.json')).kind).toBe('nestlet');
});

it('fails with the path when the file is not a host description', async () => {
  const path = await file('{"executable":"/bin/host"}');
  await expect(nestlet(path).connect()).rejects.toThrow(`Invalid Nestlet host file "${path}"`);
});

it('rejects a file that is not JSON', async () => {
  await expect(nestlet(await file('not json')).connect()).rejects.toThrow(SyntaxError);
});

it('opens a lazy client from a host file without launching the host', async () => {
  const path = await file(
    JSON.stringify({
      executable: '/bin/host',
      assets: {},
      backend: { kind: 'qemu' },
      images: { http: '/oci' },
      system: {
        store: '/store',
        firmware: { code: '/code.fd', varsTemplate: '/vars.fd' },
        nat: true,
      },
    }),
  );
  const connection = await nestlet(path).connect();
  await connection.close();
});
