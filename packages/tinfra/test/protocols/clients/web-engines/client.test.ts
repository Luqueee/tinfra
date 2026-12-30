import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateWebModel, artifacts } from 'tinfra/codegen';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { playwright, puppeteer, webClient } from '../../../../src/protocols/clients/web';

declare module '../../../../src/protocols/clients/web/session/client' {
  interface WebModels {
    realFixture: {
      readonly home: {
        readonly elements: { readonly name: {}; readonly greet: {}; readonly greeting: {} };
      };
    };
  }
}

const source = 'web.json';
const declared = { kind: 'declared', source } as const;
const contract = {
  version: 1,
  protocol: 'web',
  pages: [
    {
      id: 'home',
      path: '/',
      provenance: declared,
      elements: [
        { id: 'name', provenance: declared, locator: { by: 'label', label: 'Name' } },
        {
          id: 'greet',
          provenance: declared,
          locator: { by: 'role', role: 'button', name: 'Greet' },
        },
        { id: 'greeting', provenance: declared, locator: { by: 'testId', id: 'greeting' } },
      ],
    },
  ],
};
const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(`<!doctype html><label>Name <input></label>
    <button onclick="localStorage.setItem('name', document.querySelector('input').value); document.querySelector('[data-testid=greeting]').textContent = 'Hello, ' + localStorage.getItem('name')">Greet</button>
    <p data-testid="greeting"></p><script>document.querySelector('[data-testid=greeting]').textContent = localStorage.getItem('name') || 'Ready';</script>`);
});
let root = '';
let url = '';

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'tinfra-real-web-'));
  const directory = join(root, '.tinfra', 'realFixture');
  await mkdir(directory, { recursive: true });
  const bytes = new TextEncoder().encode(JSON.stringify(contract));
  await writeFile(join(root, source), bytes);
  await artifacts.write(generateWebModel({ id: source, model: 'realFixture', bytes }), directory);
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

describe.each([
  ['Playwright', playwright],
  ['Puppeteer', puppeteer],
] as const)('%s generated client', (_name, createDriver) => {
  it('drives the declared model in isolated contexts and closes them', async () => {
    const factory = webClient({
      driver: createDriver(),
      model: 'realFixture',
      root: pathToFileURL(`${root}/`),
    });
    const client = await factory({ url }, { signal: new AbortController().signal });
    try {
      const home = await client.open('home');
      await home.fill('name', 'Ada');
      await home.click('greet');
      expect(await home.text('greeting')).toBe('Hello, Ada');
      const other = await client.open('home');
      expect(await other.text('greeting')).toBe('Ready');
      await other.fill('name', 'Bob');
      await other.click('greet');
      expect(await other.text('greeting')).toBe('Hello, Bob');
      expect(await home.text('greeting')).toBe('Hello, Ada');
      await client[Symbol.asyncDispose]();
      await expect(home.click('greet')).rejects.toThrow();
    } finally {
      await client[Symbol.asyncDispose]();
    }
  }, 30_000);
});
