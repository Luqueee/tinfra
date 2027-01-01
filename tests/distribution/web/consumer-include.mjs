import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { external } from 'tinfra/resources';
import { generateWebModel, artifacts } from 'tinfra/codegen';
import { tinfra } from 'tinfra';
import { web } from 'tinfra/protocols';

const calls = [];
const driver = {
  name: 'consumer',
  bodyCapabilities: { request: false, response: false },
  async launch() {
    return {
      bodyCapabilities: this.bodyCapabilities,
      async newContext() {
        return {
          events: (async function* () {})(),
          async newPage() {
            let current = 'about:blank';
            return {
              native: null,
              async goto(url) {
                calls.push(url);
                current = url;
              },
              url: () => current,
              async close() {},
            };
          },
          async close() {},
        };
      },
      async close() {},
    };
  },
};

const root = mkdtempSync(join(tmpdir(), 'tinfra-web-include-'));
const previousProject = process.env.TINFRA_OUTPUT_PROJECT;
const previousOutput = process.env.TINFRA_OUTPUT_ROOT;
try {
  for (const [name, path] of [
    ['site', '/parent'],
    ['child-site', '/child'],
    ['child-nested-site', '/nested'],
  ]) {
    const id = `web-${name}.json`;
    const source = new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        protocol: 'web',
        pages: [
          { id: 'home', path, provenance: { kind: 'declared', source: id }, elements: [] },
        ],
      }),
    );
    const target = join(root, 'override', name);
    mkdirSync(target, { recursive: true });
    writeFileSync(join(root, id), source);
    await artifacts.write(generateWebModel({ id, bytes: source }), target);
  }
  // Each binding reads the model generated under its own name, in the selected project's folder.
  const binding = () => ({ clientScope: 'test', client: web.bind(driver) });
  const resource = external(
    { url: 'http://example.test' },
    { endpoints: { url: { protocol: 'http' } } },
  );
  const nested = tinfra.bind('site', resource, binding());
  const child = tinfra.bind('site', resource, binding()).include('nested', nested);
  const project = tinfra.bind('site', resource, binding()).include('child', child);
  process.env.TINFRA_OUTPUT_PROJECT = root;
  process.env.TINFRA_OUTPUT_ROOT = 'override';
  const session = await project.runtime.session(['site', 'child-site', 'child-nested-site']);
  try {
    const suite = await session.suite(['site', 'child-site', 'child-nested-site']);
    const test = await suite.test(['site', 'child-site', 'child-nested-site']);
    await test.values.site.client.open('home');
    await test.values['child-site'].client.open('home');
    await test.values['child-nested-site'].client.open('home');
    assert.deepEqual(calls, [
      'http://example.test/parent',
      'http://example.test/child',
      'http://example.test/nested',
    ]);
  } finally {
    await session.close();
  }
  writeFileSync(join(root, 'web-child-site.json'), 'changed');
  await using changed = await project.start({ needs: ['child-site'] });
  await assert.rejects(changed.values['child-site'].client.open('home'), /stale/);
} finally {
  if (previousProject === undefined) delete process.env.TINFRA_OUTPUT_PROJECT;
  else process.env.TINFRA_OUTPUT_PROJECT = previousProject;
  if (previousOutput === undefined) delete process.env.TINFRA_OUTPUT_ROOT;
  else process.env.TINFRA_OUTPUT_ROOT = previousOutput;
  rmSync(root, { recursive: true, force: true });
}
