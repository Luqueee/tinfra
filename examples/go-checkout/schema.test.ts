import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import t from '#project';
import { schema } from '#schema';

await test('schema.ts is what tinfra introspect reads after the Go migration', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-schema-'));
  try {
    const { path } = await t.introspect('db', {
      dir,
      cwd: fileURLToPath(new URL('.', import.meta.url)),
    });
    const generated: unknown = await import(pathToFileURL(path).href);
    assert.deepEqual(Reflect.get(Object(generated), 'schema'), schema);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
