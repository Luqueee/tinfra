import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'puppeteer-core';
import { generateWebModel, artifacts } from 'tinfra/codegen';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { playwright, puppeteer, web } from '../../../../src/protocols/clients/web';
import type { WebClient } from '../../../../src/protocols/clients/web';
import { contract, document } from './support/spa';
import type { SpaModel } from './support/spa';

const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(document);
});
let root = '';
let url = '';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'tinfra-real-web-'));
  const directory = join(root, '.tinfra', 'site');
  await mkdir(directory, { recursive: true });
  const bytes = new TextEncoder().encode(JSON.stringify(contract));
  await writeFile(join(root, 'web.json'), bytes);
  await artifacts.write(generateWebModel({ id: 'web.json', bytes }), directory);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server has no TCP address');
  url = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server.listening) {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
  if (root) await rm(root, { recursive: true, force: true });
});

const short = { timeoutMs: 1000 };

describe.each([
  ['Playwright', playwright],
  ['Puppeteer', puppeteer],
] as const)('%s generated client', (_name, createDriver) => {
  async function open() {
    const factory = web.bind(createDriver());
    const handle = await factory(
      { url },
      {
        binding: 'site',
        signal: new AbortController().signal,
        outputRoot: '.tinfra',
        outputProject: root,
      },
    );
    if (!modeled<WebClient<unknown, SpaModel>>(handle)) throw new Error('not a web client');
    return handle;
  }

  it('waits for hydration and keeps every open a separate user', async () => {
    await using client = await open();
    const home = await client.open('home');
    await home.ui.name.fill('Ada');
    await home.ui.greet.click();
    await home.ui.greeting.waitFor({ text: 'Hello, Ada', timeoutMs: 5000 });
    const other = await client.open('home');
    await other.ui.greeting.waitFor({ text: 'Ready', timeoutMs: 5000 });
    await client[Symbol.asyncDispose]();
    await expect(home.ui.greet.click()).rejects.toThrow();
  }, 60_000);

  it('follows SPA transitions in the same tab and refuses stale views', async () => {
    await using client = await open();
    const home = await client.open('home');
    await home.ui.name.fill('Ada');
    await home.ui.greet.click();
    await home.ui.dashboard.click();
    const dashboard = await home.at('dashboard', { timeoutMs: 5000 });
    expect(await dashboard.ui.welcome.text()).toBe('Welcome Ada');
    await expect(home.ui.greeting.text()).rejects.toThrow('stale');
    const user = await dashboard.goto('user', { id: 'a b' });
    expect(await user.ui.userId.text()).toBe('User a b');
    await expect(user.at('home', short)).rejects.toThrow('did not reach');
  }, 60_000);

  it('fills nothing but one editable text input', async () => {
    await using client = await open();
    const home = await client.open('home');
    await expect(home.locate({ by: 'label', label: 'Code' }).fill('x', short)).rejects.toThrow();
    await expect(
      home.locate({ by: 'role', role: 'button', name: 'Greet' }).fill('x', short),
    ).rejects.toThrow();
    await expect(home.locate({ by: 'testId', id: 'twice' }).fill('x', short)).rejects.toThrow();
    await expect(home.ui.twice.text()).rejects.toThrow();
    await expect(home.ui.greet.waitFor({ text: 'Bye', timeoutMs: 300 })).rejects.toThrow('300ms');
  }, 60_000);

  it('acts on the element that is there now, not on one it replaced', async () => {
    await using client = await open();
    const home = await client.open('home');
    await home.ui.greeting.waitFor({ text: 'Ready', timeoutMs: 5000 });
    await home.ui.replace.click();
    await expect(home.locate({ by: 'label', label: 'Name' }).fill('x', short)).rejects.toThrow();
    await home.ui.greet.click();
    expect(await home.ui.greeting.text()).toBe('Replaced');
  }, 60_000);
});

it('starts a new browser after the process of the shared one is killed', async () => {
  const factory = web.bind(puppeteer());
  await using client = await factory(
    { url },
    {
      binding: 'site',
      signal: new AbortController().signal,
      outputRoot: '.tinfra',
      outputProject: root,
    },
  );
  if (!modeled<WebClient<Page, SpaModel>>(client)) throw new Error('not a web client');
  const first = await client.open('home');
  const process = first.native.browser().process();
  if (!process) throw new Error('no browser process');
  const exited = once(process, 'exit');
  process.kill('SIGKILL');
  await exited;
  await expect(client.open('home')).rejects.toThrow('has closed or crashed');
  const second = await client.open('home');
  await second.ui.greeting.waitFor({ text: 'Ready', timeoutMs: 5000 });
  await first.close();
}, 60_000);

/** The types a project view gives a client; the value is the same. */
function modeled<Typed extends object>(client: object | Typed): client is Typed {
  return 'open' in client;
}
