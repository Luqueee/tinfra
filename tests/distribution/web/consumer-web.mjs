import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { webClient } from 'tinfra';
import { generateWebModel, artifacts, resolveWebDiscovery } from 'tinfra/codegen';
import { contracts, sourceAdapters } from 'tinfra/adapters';
import { compareStartPlan, serviceFromStartPlan } from '@tinfra/kit';

/** @param {string} left @param {string} right */
function compareSources(left, right) {
  return left.localeCompare(right);
}
const webContract = {
  version: 1,
  protocol: 'web',
  pages: [
    {
      id: 'home',
      path: '/',
      provenance: { kind: 'declared', source: 'web.json' },
      elements: [
        {
          id: 'login',
          provenance: { kind: 'declared', source: 'web.json' },
          locator: { by: 'role', role: 'button', name: 'Log in' },
        },
        {
          id: 'dynamic',
          provenance: { kind: 'observed', source: 'browser' },
          opaque: 'No stable locator',
        },
      ],
    },
  ],
};
assert.equal(contracts.decodeWeb(webContract).pages[0].elements[0].id, 'login');
assert.throws(() => contracts.decodeWeb({ ...webContract, unexpected: true }));
const webModel = generateWebModel({
  id: 'web.json',
  bytes: new TextEncoder().encode(JSON.stringify(webContract)),
});
assert.match(webModel.files['web.ts'], /"login":\s*\{\s*"by": "role"/);
assert.doesNotMatch(webModel.files['web.ts'].split('export const facts')[0], /dynamic/);
assert.match(webModel.files['web.ts'], /No stable locator/);
assert.equal(webModel.generator, 'tinfra-web-model-2');

/** @type {{ value?: { target: string, limits: { pages: number }, risks: string, coverage: string } }} */
const notice = {};
const observation = sourceAdapters.observeWeb(
  {
    name: 'unused',
    bodyCapabilities: { request: false, response: false },
    launch() {
      throw new Error('Denied observation must not launch a browser');
    },
  },
  {
    target: 'https://example.test/path?secret=hidden#fragment',
    limits: { pages: 2 },
    consent(value) {
      notice.value = value;
      return false;
    },
  },
);
const denied = await observation.detect({
  cwd: process.cwd(),
  signal: new AbortController().signal,
});
assert.equal(observation.level, 'N0');
assert.equal(denied.matched, false);
assert.ok(denied.diagnostics.some((diagnostic) => diagnostic.code === 'WEB-CONSENT-DENIED'));
assert.ok(notice.value);
assert.equal(notice.value.target, 'https://example.test/path');
assert.equal(notice.value.limits.pages, 2);
assert.match(notice.value.risks, /requests/i);
assert.match(notice.value.coverage, /origin/i);

const root = mkdtempSync(join(tmpdir(), 'tinfra-web-consumer-'));
try {
  const planned = join(root, 'planned');
  assert.deepEqual(
    await artifacts.plan(webModel, planned),
    [...Object.keys(webModel.files), 'tinfra-manifest.json'].toSorted(),
  );
  assert.equal(existsSync(planned), false);
  const bytes = new TextEncoder().encode(JSON.stringify(webContract));
  const directory = join(root, '.tinfra', 'site');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(root, 'web.json'), bytes);
  await artifacts.write(generateWebModel({ id: 'web.json', model: 'site', bytes }), directory);
  const calls = [];
  let closed = false;
  const driver = {
    name: 'consumer',
    bodyCapabilities: { request: false, response: false },
    async launch() {
      calls.push('launch');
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
                locate(locator) {
                  calls.push(locator);
                  return {
                    async fill(value) {
                      calls.push(value);
                    },
                    async click() {
                      calls.push('click');
                    },
                    async text() {
                      return 'Welcome';
                    },
                    async waitFor() {},
                  };
                },
              };
            },
            async close() {},
          };
        },
        async close() {
          closed = true;
        },
      };
    },
  };
  const factory = webClient({ driver, model: 'site', root: pathToFileURL(`${root}/`) });
  assert.deepEqual(calls, []);
  const client = await factory(
    { url: 'http://example.test' },
    { signal: new AbortController().signal },
  );
  const home = await client.open('home');
  await home.fill('login', 'Ada');
  await home.click('login');
  assert.equal(await home.text('login'), 'Welcome');
  assert.deepEqual(calls, [
    'launch',
    'http://example.test/',
    { by: 'role', role: 'button', name: 'Log in' },
    'Ada',
    { by: 'role', role: 'button', name: 'Log in' },
    'click',
    { by: 'role', role: 'button', name: 'Log in' },
  ]);
  await client[Symbol.asyncDispose]();
  assert.equal(closed, true);
  const frontendPlan = {
    command: ['npm', 'run', 'dev'],
    cwd: root,
    env: {},
    port: { kind: 'fixed', value: 3000 },
    readiness: { type: 'http', path: '/' },
    diagnostics: [],
  };
  const frontendService = await serviceFromStartPlan(frontendPlan, root);
  assert.deepEqual(frontendService.listen, { port: 3000 });
  assert.deepEqual((await compareStartPlan(frontendPlan, frontendService, root)).differences, []);
  mkdirSync(join(root, 'node_modules', 'next'), { recursive: true });
  mkdirSync(join(root, 'node_modules', 'react-router'), { recursive: true });
  mkdirSync(join(root, 'app', 'users', '[id]'), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ dependencies: { next: '15.5.9', 'react-router': '7.14.2' } }),
  );
  writeFileSync(
    join(root, 'node_modules', 'next', 'package.json'),
    JSON.stringify({ name: 'next', version: '15.5.9' }),
  );
  writeFileSync(
    join(root, 'node_modules', 'react-router', 'package.json'),
    JSON.stringify({ name: 'react-router', version: '7.14.2' }),
  );
  writeFileSync(
    join(root, 'app', 'users', '[id]', 'page.tsx'),
    'export default function Page() {}',
  );
  writeFileSync(
    join(root, 'app', 'routes.ts'),
    'import { route } from "@react-router/dev/routes"; export default [route("users/:id", "routes/users.tsx")];',
  );
  const discovered = await resolveWebDiscovery(
    [sourceAdapters.nextAppRouter(), sourceAdapters.reactRouter()],
    {
      cwd: root,
      signal: new AbortController().signal,
      levelCap: 'N1',
    },
  );
  assert.equal(discovered.level, 'N1');
  assert.deepEqual(
    discovered.evidence.map((fact) => fact.provenance.source).toSorted(compareSources),
    ['app/routes.ts', 'app/users/[id]/page.tsx'],
  );
  assert.equal(discovered.conflicts[0]?.subject, '/users/:id');
  assert.ok(discovered.evidence.every((fact) => fact.provenance.kind === 'static'));
} finally {
  rmSync(root, { recursive: true, force: true });
}
