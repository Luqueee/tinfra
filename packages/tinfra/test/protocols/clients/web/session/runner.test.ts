import { spawnSync } from 'node:child_process';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { project } from './fake-site';

// A `node --test` file over a driver that logs what it opens and closes. `/dashboard` never loads.
const suite = `
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { describe } from 'node:test';
import { tinfra } from 'tinfra';
import { nodeTest } from 'tinfra/node-test';
import { web } from 'tinfra/protocols';
import { external } from 'tinfra/resources';

const log = (event) => console.log('EVENT ' + event);
const closed = new Set();
const closes = new EventEmitter();
const capabilities = { request: false, response: false };
let contexts = 0;
const tab = (id) => {
  let url = 'about:blank';
  const goto = async (to, { signal }) => {
    if (to.endsWith('/dashboard')) {
      log('pending ' + id);
      if (!signal.aborted) await once(signal, 'abort');
      log('aborted ' + id);
      throw signal.reason;
    }
    url = to;
  };
  return { native: id, goto, url: () => url, close: async () => {} };
};
const newContext = async () => {
  const id = ++contexts;
  const close = async () => {
    closed.add(id);
    log('closed ' + id);
    closes.emit('closed');
  };
  return { events: (async function* () {})(), newPage: async () => tab(id), close };
};
const driver = {
  name: 'fake',
  bodyCapabilities: capabilities,
  launch: async () => {
    log('launch');
    return { bodyCapabilities: capabilities, newContext, close: async () => log('browser closed') };
  },
};
const app = external({ url: 'http://example.test' }, { endpoints: { url: { protocol: 'http' } } });
const test = tinfra.bind('site', app, { client: web.bind(driver) }).test(nodeTest);
const opened = [];
const all = new EventEmitter();
const remember = (page) => {
  opened.push(page.native);
  all.emit('opened');
};

describe('one worker', { concurrency: true }, () => {
  test('survives', { needs: ['site'] }, async ({ site: { client } }) => {
    const page = await client.open('home');
    const others = () => opened.length === 3 && opened.every((id) => closed.has(id));
    while (!others()) await Promise.race([once(closes, 'closed'), once(all, 'opened')]);
    assert.equal(closed.has(page.native), false);
    const next = await page.goto('login');
    assert.equal(next.url(), 'http://example.test/login');
    log('survived ' + page.native);
  });
  // \`todo\`: these end badly on purpose and must not fail the file.
  test('fails', { needs: ['site'], todo: true }, async ({ site: { client } }) => {
    remember(await client.open('home'));
    throw new Error('on purpose');
  });
  test('times out', { needs: ['site'], todo: true, timeout: 500 }, async ({ site: { client } }) => {
    remember(await client.open('home'));
    await client.open('dashboard');
  });
  test('leaves a navigation behind', { needs: ['site'] }, async ({ site: { client } }) => {
    const page = await client.open('home');
    remember(page);
    client.open('dashboard').catch((error) => log('abandoned ' + error.name));
  });
});
`;

it('shares one browser between the tests of a worker and ends each one’s contexts', async () => {
  await using files = await project();
  await mkdir(join(files.root, 'node_modules'));
  await symlink(resolve('packages/tinfra'), join(files.root, 'node_modules/tinfra'), 'dir');
  await writeFile(join(files.root, 'worker.test.mjs'), suite);
  const { status, stdout } = spawnSync('node', ['--test', 'worker.test.mjs'], {
    cwd: files.root,
    encoding: 'utf8',
    timeout: 20_000,
  });
  const events = [...stdout.matchAll(/EVENT (.*)/g)].map(([, event = '']) => event);
  expect(status, stdout).toBe(0);
  const of = (kind: string) => events.filter((event) => event.startsWith(`${kind} `));
  expect(events.filter((event) => event === 'launch')).toHaveLength(1);
  // Every context that was opened closed, and the survivor's last of them all.
  const survivor = of('survived')[0]?.replace('survived ', '');
  expect(new Set(of('closed')).size).toBe(6);
  expect(events.indexOf(`closed ${survivor}`)).toBeGreaterThan(
    events.indexOf(`survived ${survivor}`),
  );
  // One navigation of the test that timed out, one of the test that ended without waiting for it.
  expect(of('aborted').length).toBe(of('pending').length);
  expect(of('pending')).toHaveLength(2);
  expect(events.at(-1)).toBe('browser closed');
}, 30_000);
