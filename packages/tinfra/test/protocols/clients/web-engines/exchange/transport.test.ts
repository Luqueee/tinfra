import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createSecureServer } from 'node:http2';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import type { Page as PuppeteerPage } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { playwright, puppeteer, web } from '../../../../../src/protocols/clients/web';
import type { ObservedPage } from '../../../../../src/protocols/clients/web';
import { reservedBytes } from '../../../../../src/protocols/clients/web/exchange';
import { cart, drivers, opened, order, post, script, send, startOrigin } from './origin';
import type { Handler } from './origin';

const versions: string[] = [];
let directory = '';
let url = '';
let close = async () => {};

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'tinfra-observe-tls-'));
  const key = join(directory, 'key.pem');
  const certificate = join(directory, 'certificate.pem');
  const request = 'req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=localhost';
  execFileSync('openssl', [...request.split(' '), '-keyout', key, '-out', certificate], {
    stdio: 'ignore',
  });
  const server = createSecureServer({
    key: await readFile(key),
    cert: await readFile(certificate),
  });
  server.on('request', (incoming, response) => {
    incoming.resume();
    incoming.on('end', () => {
      if (incoming.url === '/orders') {
        versions.push(incoming.httpVersion);
        response.writeHead(201, { 'content-type': 'application/json' });
        response.end('{"orderId":7}');
      } else if (incoming.url === '/cart') response.writeHead(204).end();
      else response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server has no TCP address');
  url = `https://127.0.0.1:${address.port}`;
  close = () => new Promise<void>((resolve) => server.close(() => resolve()));
});

afterAll(async () => {
  void close();
  await rm(directory, { recursive: true, force: true });
});

async function multiplexed(page: ObservedPage) {
  versions.length = 0;
  await page.goto('/');
  const both = `${post('/orders', '{}')}; void fetch('/cart', { method: 'DELETE' })`;
  const results = await page.observe({ order, cart }, script(page, both));
  expect(results.order.expectStatus(201).source).toBe('network');
  expect(results.cart.expectStatus(204).networkStatus).toBe(204);
  expect(versions).toEqual(['2.0']);
}

const playwrightPage = (value: unknown): value is Page =>
  typeof value === 'object' && value !== null && 'context' in value;
const puppeteerPage = (value: unknown): value is PuppeteerPage =>
  typeof value === 'object' && value !== null && 'createCDPSession' in value;

const ignore = ['Security.setIgnoreCertificateErrors', { ignore: true }] as const;

describe('exchanges over TLS and HTTP/2', () => {
  it('are read by Playwright', async () => {
    await using browser = await web.launch(playwright());
    await using page = await browser.page({ baseUrl: url });
    const { native } = page;
    if (!playwrightPage(native)) throw new Error('not a Playwright page');
    const session = await native.context().newCDPSession(native);
    await session.send(...ignore);
    await multiplexed(page);
  }, 60_000);

  it('are read by Puppeteer', async () => {
    await using browser = await web.launch(puppeteer());
    await using page = await browser.page({ baseUrl: url });
    const { native } = page;
    if (!puppeteerPage(native)) throw new Error('not a Puppeteer page');
    const session = await native.createCDPSession();
    await session.send(...ignore);
    await multiplexed(page);
  }, 60_000);
});

describe.each(drivers)('%s disconnect', (_name, driver) => {
  it('rejects at once when the browser goes away, and releases', async () => {
    const origin = await startOrigin({});
    const browser = await opened(driver(), origin.url);
    const page = await browser.page();
    const started = Date.now();
    const closing = async () => {
      await browser.close();
    };
    await expect(page.observe(order, closing)).rejects.toThrow('page closed');
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(reservedBytes()).toBe(0);
    await origin.close();
  }, 60_000);
});

// An API on another origin, which allows the page's credentialed requests but not `/blocked`.
const allowed: Handler = (request, response) => {
  response.setHeader('access-control-allow-origin', request.headers.origin ?? '');
  response.setHeader('access-control-allow-credentials', 'true');
  response.setHeader('access-control-allow-headers', 'content-type');
  if (request.method === 'OPTIONS') response.writeHead(204).end();
  else send(response, 201, JSON.stringify({ orderId: request.headers.cookie ? 2 : 1 }));
};
const cross = (target: string, init: string) =>
  `void fetch('${target}', { method: 'POST', ${init} })`;
const json = "credentials: 'include', headers: { 'content-type': 'application/json' }, body: '{}'";

describe.each(drivers)('%s match.origin', (_name, driver) => {
  let origin: Awaited<ReturnType<typeof startOrigin>>;
  let api: Awaited<ReturnType<typeof startOrigin>>;
  let browser: Awaited<ReturnType<typeof opened>>;
  beforeAll(async () => {
    origin = await startOrigin({ '/orders': allowed });
    api = await startOrigin({
      '/orders': allowed,
      '/blocked': (_request, response) => send(response, 201, '{"orderId":3}'),
    });
    browser = await opened(driver(), origin.url);
  }, 120_000);
  afterAll(async () => {
    await browser?.close();
    await Promise.all([origin?.close(), api?.close()]);
  });

  it('observes a plain and a credentialed cross-origin call, not its preflight', async () => {
    await using page = await browser.page();
    const match = { origin: `${api.url}/` };
    const plain = cross(`${api.url}/orders`, "body: '{}'");
    const first = await page.observe(order, script(page, plain), { match });
    expect(first.expectStatus(201).data.orderId).toBe(1);
    await script(page, "document.cookie = 'session=1'")();
    api.ledger.length = 0;
    const credentialed = cross(`${api.url}/orders`, json);
    const second = await page.observe(order, script(page, credentialed), { match });
    expect(second.expectStatus(201).data.orderId).toBe(2);
    expect(api.ledger).toEqual(['OPTIONS /orders', 'POST /orders']);
  }, 60_000);

  it('gives no result for a response that CORS blocks', async () => {
    await using page = await browser.page();
    const blocked = { ...order, path: '/blocked' };
    const sent = cross(`${api.url}/blocked`, "body: '{}'");
    await expect(
      page.observe(blocked, script(page, sent), { match: { origin: api.url } }),
    ).rejects.toThrow('net::ERR_FAILED');
  }, 60_000);

  it('names the origin a fitting request went to, and nothing of its URL', async () => {
    await using page = await browser.page();
    const sent = cross(`${api.url}/orders?token=canary`, "body: '{}'");
    const failure = await page
      .observe(order, script(page, sent), { timeoutMs: 1500 })
      .then(() => '', String);
    expect(failure).toContain(`went to ${api.url}, which match.origin can name`);
    expect(failure).not.toContain('canary');
  }, 60_000);

  it('rejects what is not an http origin before the action', async () => {
    await using page = await browser.page();
    let calls = 0;
    const invalid = ['/api', '?q=canary', '#canary'].map((tail) => `${api.url}${tail}`);
    invalid.push('http://canary:canary@localhost', 'ws://localhost', 'canary');
    for (const value of invalid) {
      const failure = await page
        .observe(order, () => void (calls += 1), { match: { origin: value } })
        .then(() => '', String);
      expect(failure).toContain('match.origin must be an http(s) origin');
      expect(failure).not.toContain('canary');
    }
    expect(calls).toBe(0);
  }, 60_000);

  it('observes two origins of one action by nesting, and rejects the same one twice', async () => {
    await using page = await browser.page();
    const action = script(
      page,
      `${post('/orders', '{}')}; ${cross(`${api.url}/orders`, "body: '{}'")}`,
    );
    const remote = { match: { origin: api.url } };
    let inner: Promise<number> | undefined;
    const outer = await page.observe(order, async () => {
      inner = page.observe(order, action, remote).then((result) => result.status);
      await inner;
    });
    expect([outer.status, await inner]).toEqual([201, 201]);
    await expect(
      page.observe(order, () =>
        page.observe(order, action, { match: { origin: origin.url } }).then(() => undefined),
      ),
    ).rejects.toThrow('two selectors');
  }, 60_000);
});
