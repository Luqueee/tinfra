// Run by tooling/distribution/src/consumer/go-wasm/smoke.ts inside a consumer that installed the
// tinfra tarball, with Go 1.25 or newer on PATH. Arguments: a Gin application and a broken one.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { importers } from 'tinfra/codegen';
import { sourceAdapters } from 'tinfra/adapters';

const [app, broken] = process.argv.slice(2);
const operations = [
  { id: 'getUser', method: 'GET', path: '/user/:name' },
  { id: 'admin', method: 'POST', path: '/admin' },
];
const load = (root = app, wanted = operations) => importers.gin.load({ root, operations: wanted });

assert.equal(existsSync('node_modules/@tinfra'), false);
const first = await load();
assert.deepEqual(
  first.contract.operations.map(({ id }) => id),
  ['getUser', 'admin'],
);

// More at once than the host runs together.
for (const result of await Promise.all(Array.from({ length: 12 }, () => load())))
  assert.deepEqual(result, first);

const controller = new AbortController();
const cancelled = sourceAdapters.gin.discover(
  { kind: 'gin', root: app, operations },
  { cwd: app, signal: controller.signal },
);
const concurrent = load();
setTimeout(() => controller.abort(), 5);
await assert.rejects(cancelled, /The operation was aborted/);
assert.deepEqual(await concurrent, first);

await assert.rejects(load(app, [{ id: 'absent', method: 'GET', path: '/absent' }]), /\/absent/);
await assert.rejects(load(broken), /undefinedHandler/);

// Windows spells it `Path`; `process.env` matches either.
const path = process.env.PATH;
// Not empty: Bun then searches its default path.
process.env.PATH = app;
await assert.rejects(load(), /requires Go 1\.25 on PATH/);
process.env.PATH = path;
