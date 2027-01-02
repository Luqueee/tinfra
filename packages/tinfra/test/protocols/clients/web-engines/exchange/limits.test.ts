import { inspect } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { captureLimits, reservedBytes } from '../../../../../src/protocols/clients/web/exchange';
import { closeAll, drivers, gzipped, json, opened, script, send, startOrigin } from './origin';

const limit = captureLimits.maxBodyBytes;
const document = (bytes: number) => JSON.stringify('a'.repeat(bytes - 2));
const operation = (path: string) =>
  ({ method: 'POST', path, responses: { 200: z.string() } }) as const;
const call = (path: string, body = "''") =>
  `void fetch('${path}', { method: 'POST', body: ${body} })`;
const canary = 'SECRET-CANARY-4711';

const failed = (error: unknown) => inspect(error, { depth: 8 });

const routes: Parameters<typeof startOrigin>[0] = {
  '/exact': gzipped(document(limit)),
  '/over': gzipped(document(limit + 1)),
  // Text outside Latin-1 takes two bytes a character in the browser's buffer.
  '/wide': gzipped(JSON.stringify(`€${'a'.repeat(limit - 5)}`)),
  '/chunked': (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    for (let at = 0; at < 40; at++) response.write('a'.repeat(65_536));
    response.end();
  },
  '/stream': (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write('"');
  },
  '/small': json(200, 'ok'),
  '/leak': (_request, response) =>
    send(response, 200, `{"token":"${canary}`, { 'x-token': canary }),
};

describe.each(drivers)('%s capture bounds', (_name, driver) => {
  let origin: Awaited<ReturnType<typeof startOrigin>>;
  let browser: Awaited<ReturnType<typeof opened>>;
  beforeAll(async () => {
    origin = await startOrigin(routes);
    browser = await opened(driver(), origin.url);
  }, 120_000);
  afterAll(async () => {
    await closeAll(browser?.close(), origin?.close());
  });

  it.each(['/exact', '/wide'])(
    'reads all of %s, up to the limit',
    async (path) => {
      await using page = await browser.page();
      const result = await page.observe(operation(path), script(page, call(path)));
      expect(result.expectStatus(200).data.length).toBeGreaterThan(limit - 10);
    },
    60_000,
  );

  it.each(['/over', '/chunked'])(
    'rejects %s, which decompresses or adds up past it',
    async (path) => {
      await using page = await browser.page();
      await expect(page.observe(operation(path), script(page, call(path)))).rejects.toThrow(
        'exceeds 1048576 bytes',
      );
      expect(reservedBytes()).toBe(0);
    },
    60_000,
  );

  it('validates a request body at the limit and rejects one past it', async () => {
    await using page = await browser.page();
    const upload = (bytes: number) => call('/small', `JSON.stringify('a'.repeat(${bytes - 2}))`);
    const options = { request: { body: z.string() } };
    const result = await page.observe(operation('/small'), script(page, upload(limit)), options);
    expect(result.request.body.length).toBe(limit - 2);
    await expect(
      page.observe(operation('/small'), script(page, upload(limit + 1)), options),
    ).rejects.toThrow('complete body within 1048576 bytes');
    const binary = call('/small', 'new Blob([new Uint8Array([34, 255, 34])])');
    const bytes = await page.observe(operation('/small'), script(page, binary), options);
    expect(bytes.request.body).toBe('�');
  }, 60_000);

  it('never validates an unfinished stream', async () => {
    await using page = await browser.page();
    await expect(
      page.observe(operation('/stream'), script(page, call('/stream')), { timeoutMs: 1500 }),
    ).rejects.toThrow('did not complete');
    expect(reservedBytes()).toBe(0);
  }, 60_000);

  it('refuses, before the action, what the worker has no room for', async () => {
    const room = captureLimits.maxReservedBytes / limit;
    const pages = await Promise.all(Array.from({ length: room + 1 }, () => browser.page()));
    const controller = new AbortController();
    const held = pages
      .slice(0, room)
      .map((page) =>
        page.observe(operation('/small'), () => undefined, { signal: controller.signal }),
      );
    const settled = Promise.allSettled(held);
    let calls = 0;
    await expect(
      pages[room]?.observe(operation('/small'), () => void (calls += 1)),
    ).rejects.toThrow('are free in this worker');
    expect(calls).toBe(0);
    controller.abort();
    await settled;
    expect(reservedBytes()).toBe(0);
    await Promise.all(pages.map((page) => page.close()));
  }, 60_000);

  it('keeps payloads, headers and queries out of failures', async () => {
    await using page = await browser.page();
    const leak = call(`/leak?key=${canary}`, `'${canary}'`);
    const action = script(page, leak);
    const failures = [
      await page.observe(operation('/leak'), action).then(() => '', failed),
      await page
        .observe(operation('/leak'), action, { request: { body: z.number() } })
        .then(() => '', failed),
    ];
    for (const failure of failures) {
      expect(failure).toContain('/leak');
      expect(failure).not.toContain(canary);
    }
  }, 60_000);
});
