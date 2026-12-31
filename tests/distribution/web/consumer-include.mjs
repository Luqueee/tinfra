import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { external } from 'tinfra/resources';
import { generateWebModel, artifacts } from 'tinfra/codegen';
import { webClient } from 'tinfra';
import { tinfra } from 'tinfra';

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
            return {
              native: null,
              async goto(url) {
                calls.push(url);
              },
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
  const childRoot = join(root, 'child');
  const nestedRoot = join(childRoot, 'nested');
  for (const [projectRoot, output, path] of [
    [root, 'override', '/parent'],
    [childRoot, 'child-generated', '/child'],
    [nestedRoot, '.tinfra', '/nested'],
  ]) {
    const source = new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        protocol: 'web',
        pages: [
          { id: 'home', path, provenance: { kind: 'declared', source: 'web.json' }, elements: [] },
        ],
      }),
    );
    const target = join(projectRoot, output, 'site');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(projectRoot, 'web.json'), source);
    await artifacts.write(
      generateWebModel({ id: 'web.json', model: 'site', bytes: source }),
      target,
    );
  }
  const binding = (projectRoot) => ({
    clientScope: 'test',
    client: webClient({ driver, model: 'site', root: pathToFileURL(`${projectRoot}/`) }),
  });
  const resource = external({ url: 'http://example.test' });
  const nested = tinfra.bind('site', resource, binding(nestedRoot));
  const child = Object.assign(
    tinfra.bind('site', resource, binding(childRoot)).include('nested', nested),
    { output: 'child-generated' },
  );
  const project = Object.assign(
    tinfra.bind('site', resource, binding(root)).include('child', child),
    {
      output: 'not-selected',
    },
  );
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
  writeFileSync(join(childRoot, 'web.json'), 'changed');
  await assert.rejects(project.start({ needs: ['child-site'] }), /stale/);
  process.env.TINFRA_OUTPUT_PROJECT = childRoot;
  await assert.rejects(project.start({ needs: ['site'] }), /stale/);
  const unsafeChild = Object.assign(tinfra.bind('site', resource, binding(childRoot)), {
    output: '../override',
  });
  await assert.rejects(
    tinfra.include('child', unsafeChild).start({ needs: ['child-site'] }),
    /stale/,
  );
} finally {
  if (previousProject === undefined) delete process.env.TINFRA_OUTPUT_PROJECT;
  else process.env.TINFRA_OUTPUT_PROJECT = previousProject;
  if (previousOutput === undefined) delete process.env.TINFRA_OUTPUT_ROOT;
  else process.env.TINFRA_OUTPUT_ROOT = previousOutput;
  rmSync(root, { recursive: true, force: true });
}
