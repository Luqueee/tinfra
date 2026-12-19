import path from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { makeDirectory, removeTree, tempDir } from '../policy-fixture';
import { driverShapeDiagnostics } from '../../../src/validation';

const roots: string[] = [];
async function fixture(files: Record<string, string>): Promise<string> {
  const root = await tempDir('tinfra-drivers-');
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    await makeDirectory(path.dirname(path.join(root, file)));
    await Bun.write(path.join(root, file), text);
  }
  return root;
}
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});

const registry = {
  modules: [
    { path: 'packages/tinfra/src/infrastructure/drivers/kv', family: 'keyvalue' as const },
    { path: 'packages/tinfra/src/infrastructure/drivers/doc', family: 'document' as const },
  ],
  packages: [
    { profile: 'facade', path: 'packages/tinfra' },
    { profile: 'engine', path: 'packages/other' },
  ],
};
const p = 'packages/tinfra';
const good: Record<string, string> = {
  ...Object.fromEntries(
    ['index', 'driver', 'dialect', 'catalog', 'isolation', 'errors'].map((n) => [
      `${p}/src/infrastructure/drivers/pg/${n}.ts`,
      n === 'dialect' ? "import type { Dialect } from 'tinfra';\nexport const d = 1;\n" : '',
    ]),
  ),
  ...Object.fromEntries(
    ['dialect', 'catalog', 'conformance'].map((n) => [
      `${p}/test/infrastructure/drivers/pg/${n}.test.ts`,
      '',
    ]),
  ),
  // Unrelated modules do not use the driver shape.
  'packages/other/src/free/anything.ts': '',
};
const without = (key: string) =>
  Object.fromEntries(Object.entries(good).filter(([file]) => file !== key));
const rules = async (files: Record<string, string>) =>
  (await driverShapeDiagnostics(await fixture(files), registry)).map(
    (d) => `${d.ruleId} ${d.path}`,
  );

it('accepts a driver with the standard files, tests and a pure dialect', async () => {
  expect(await rules(good)).toEqual([]);
});

it('rejects a missing file and an invented file name', async () => {
  expect(
    await rules({
      ...without(`${p}/src/infrastructure/drivers/pg/errors.ts`),
      [`${p}/src/infrastructure/drivers/pg/helpers.ts`]: '',
    }),
  ).toEqual([
    `DRIVER-001 ${p}/src/infrastructure/drivers/pg`,
    `DRIVER-001 ${p}/src/infrastructure/drivers/pg/helpers.ts`,
  ]);
});

it('rejects a driver without its conformance test', async () => {
  expect(await rules(without(`${p}/test/infrastructure/drivers/pg/conformance.test.ts`))).toEqual([
    `DRIVER-002 ${p}/test/infrastructure/drivers/pg/conformance.test.ts`,
  ]);
});

it('requires a loader test only when the driver has a loader', async () => {
  expect(await rules({ ...good, [`${p}/src/infrastructure/drivers/pg/loader.ts`]: '' })).toEqual([
    `DRIVER-002 ${p}/test/infrastructure/drivers/pg/loader.test.ts`,
  ]);
});

it('rejects a dialect that imports a value', async () => {
  expect(
    await rules({
      ...good,
      [`${p}/src/infrastructure/drivers/pg/dialect.ts`]:
        "import { readFileSync } from 'node:fs';\n",
    }),
  ).toEqual([`DRIVER-003 ${p}/src/infrastructure/drivers/pg/dialect.ts`]);
});

const kv = (name: string) => `${p}/src/infrastructure/drivers/kv/${name}.ts`;
const keyvalue: Record<string, string> = {
  ...Object.fromEntries(['index', 'driver', 'errors'].map((n) => [kv(n), ''])),
  [`${p}/test/infrastructure/drivers/kv/conformance.test.ts`]: '',
};

it('holds a driver of a declared key-value family to its own shape, with no dialect or catalog', async () => {
  expect(await rules(keyvalue)).toEqual([]);
  expect(await rules({ ...keyvalue, [kv('dialect')]: '' })).toEqual([
    `DRIVER-001 ${p}/src/infrastructure/drivers/kv/dialect.ts`,
  ]);
});

it('still requires the conformance test of a key-value driver', async () => {
  const { [`${p}/test/infrastructure/drivers/kv/conformance.test.ts`]: _, ...rest } = keyvalue;
  expect(await rules(rest)).toEqual([
    `DRIVER-002 ${p}/test/infrastructure/drivers/kv/conformance.test.ts`,
  ]);
});

const doc = (name: string) => `${p}/src/infrastructure/drivers/doc/${name}.ts`;
const document: Record<string, string> = {
  ...Object.fromEntries(['index', 'driver', 'errors'].map((n) => [doc(n), ''])),
  [`${p}/test/infrastructure/drivers/doc/conformance.test.ts`]: '',
};

it('holds a driver of a declared document family to its own shape, with no dialect or catalog', async () => {
  expect(await rules(document)).toEqual([]);
  expect(await rules({ ...document, [doc('dialect')]: '' })).toEqual([
    `DRIVER-001 ${p}/src/infrastructure/drivers/doc/dialect.ts`,
  ]);
  const { [`${p}/test/infrastructure/drivers/doc/conformance.test.ts`]: _, ...rest } = document;
  expect(await rules(rest)).toEqual([
    `DRIVER-002 ${p}/test/infrastructure/drivers/doc/conformance.test.ts`,
  ]);
});
