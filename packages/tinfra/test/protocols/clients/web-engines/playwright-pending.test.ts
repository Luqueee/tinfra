import { createServer } from 'node:http';
import { expect, it } from 'vitest';
import { playwright } from '../../../../src/protocols/clients/web-engines';
import { launch } from '../../../../src/protocols/clients/web/session';
import type { LaunchedBrowser } from '../../../../src/protocols/clients/web/session';
import type { WebEvent } from '../../../../src/protocols/clients/web/observation';

function assertCompleted(events: readonly WebEvent[]): void {
  const request = events.find(
    (event) => event.kind === 'request' && event.url.endsWith('/complete'),
  );
  if (!request || request.kind !== 'request') throw new Error('Completed request missing');
  const response = events.find((event) => event.kind === 'response' && event.id === request.id);
  if (!response || response.kind !== 'response') throw new Error('Correlated response missing');
  expect(request.seq).toBeLessThan(response.seq);
  expect(request.headersComplete).toBeUndefined();
  expect(response.headersComplete).toBeUndefined();
  expect(request.headers.authorization).toBe('[redacted]');
  expect(request.headers.cookie).toBe('[redacted]');
  expect(request.headers['x-request']).toBe('visible');
  expect(response.headers['set-cookie']).toBe('[redacted]');
  expect(response.headers['x-response']).toBe('visible');
}

function assertPending(events: readonly WebEvent[]): void {
  const pending = events.find(
    (event) => event.kind === 'request' && event.url.endsWith('/pending'),
  );
  if (!pending || pending.kind !== 'request') throw new Error('Pending request missing');
  expect(pending.headersComplete).toBe(false);
  expect(pending.headers['x-pending']).toBe('visible');
  for (const name of ['authorization', 'cookie', 'proxy-authorization']) {
    if (name in pending.headers) expect(pending.headers[name]).toBe('[redacted]');
  }
  expect(JSON.stringify(events)).not.toContain('pending-secret');
  expect(JSON.stringify(events)).not.toContain('fixture-secret');
  expect(JSON.stringify(events)).not.toContain('request-secret=value');
  expect(JSON.stringify(events)).not.toContain('response-secret=value');
}

async function checkServerClose(closed: Promise<Error | undefined>): Promise<void> {
  const error = await closed;
  if (error) throw error;
}

function isCollector(value: unknown): value is { gc(synchronously: boolean): void } {
  return (
    typeof value === 'object' && value !== null && 'gc' in value && typeof value.gc === 'function'
  );
}

// Fails only on Bun before 1.5.0, where collecting an earlier browser closed the later one's pipes.
it('keeps a browser usable when an earlier one is collected after its launch', async () => {
  const signal = new AbortController().signal;
  const earlier = await playwright().launch({}, { signal });
  await earlier.close();
  await using browser = await playwright().launch({}, { signal });
  const runtime: unknown = Reflect.get(globalThis, 'Bun');
  if (isCollector(runtime)) runtime.gc(true);
  await using context = await browser.newContext();
  await expect(context.newPage()).resolves.toBeDefined();
}, 30_000);

it('observes independent requests and closes with explicitly incomplete pending headers', async () => {
  let started: (() => void) | undefined;
  const pendingStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const server = createServer((request, response) => {
    if (request.url === '/pending') {
      started?.();
      return;
    }
    if (request.url === '/complete') {
      response.writeHead(200, {
        'set-cookie': 'response-secret=value; Path=/',
        'x-response': 'visible',
      });
      response.end('ok');
      return;
    }
    response.writeHead(200, {
      'content-type': 'text/html',
      'set-cookie': 'request-secret=value; Path=/',
    });
    response.end(`<!doctype html>
      <button onclick="fetch('/pending', { headers: { authorization: 'Bearer pending-secret', 'x-pending': 'visible' } }).catch(() => {})">Pending</button>
      <button onclick="fetch('/complete', { headers: { authorization: 'Bearer fixture-secret', 'x-request': 'visible' } })">Complete</button>`);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let browser: LaunchedBrowser | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing server address');
    browser = await launch(playwright());
    const page = await browser.page({ baseUrl: `http://127.0.0.1:${address.port}` });
    await page.goto('/');
    await page.locate({ by: 'role', role: 'button', name: 'Pending' }).click();
    await pendingStarted;
    await page.locate({ by: 'role', role: 'button', name: 'Complete' }).click();
    await expect
      .poll(
        () =>
          page.requests
            .events()
            .some((event) => event.kind === 'response' && event.url.endsWith('/complete')),
        { timeout: 5000 },
      )
      .toBe(true);
    assertCompleted(page.requests.events());
    // Real browser closure must meet a wall-clock deadline, not a simulated clock.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Context close timed out')), 5000);
    });
    try {
      await Promise.race([page.close(), timeout]);
    } finally {
      clearTimeout(timer);
    }
    await page.close();
    assertPending(page.requests.events());
  } finally {
    const closed = new Promise<Error | undefined>((resolve) => {
      server.close(resolve);
    });
    server.closeAllConnections();
    try {
      await browser?.close();
    } finally {
      await checkServerClose(closed);
    }
  }
}, 30_000);
