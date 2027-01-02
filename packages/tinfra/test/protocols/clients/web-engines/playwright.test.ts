import { createServer } from 'node:http';
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runWebDriverConformance } from '../../../../src/protocols/clients/web/driver/conformance';
import { playwright, puppeteer } from '../../../../src/protocols/clients/web-engines';
import { launch } from '../../../../src/protocols/clients/web/session';
import { waitForObserved } from './support/observed';

const html = `<!doctype html><title>Fixture</title>
<p>Ready</p><label>Name <input></label>
<button onclick="send()">Send request</button>
<button onclick="fetch('/api/conformance', { method: 'POST', body: 'tinfra' })">Send body</button>
<button onclick="fail()">Fail request</button>
<button onclick="broken()">Throw error</button>
<button onclick="document.cookie='private=one; path=/'">Set cookie</button>
<button onclick="done('cookie', document.cookie)">Read cookie</button>
<button onclick="redirect()">Follow redirect</button>
<button onclick="window.open('/popup')">Open popup</button>
<button aria-label="Accessible action" onclick="done('accessible', 'activated')"><span aria-hidden="true">Ignored</span></button>
<div role="button" aria-label="Explicit action" onclick="done('explicit', 'activated')">different text</div>
<span id="computed-name">Computed</span><button aria-labelledby="computed-name" onclick="done('computed', 'activated')">Ignored text</button>
<script>
function done(id, text) { const el = document.createElement('p'); el.dataset.testid = id; el.textContent = text; document.body.append(el); }
window.addEventListener('message', event => { if (event.data === 'popup-done') done('popup-done', 'done'); });
async function send() { await fetch('/api/conformance', {headers: {authorization: 'Bearer fixture-secret'}}); done('result', document.querySelector('input').value); }
async function fail() { try { await fetch('/api/failure'); } catch { done('failed', 'failed'); } }
async function redirect() { await fetch('/api/redirect'); done('redirected', 'done'); }
function broken() { window.addEventListener('error', () => done('error', 'error'), { once: true }); throw new Error('fixture page error'); }
</script>`;

let url = '';
let navigationStarted: (() => void) | undefined;
const server = createServer((request, response) => {
  if (request.url === '/slow') {
    navigationStarted?.();
    return;
  }
  if (request.url === '/api/failure') {
    request.socket.destroy();
    return;
  }
  if (request.url === '/popup') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(
      `<button onclick="throw new Error('popup error')">Error</button><script>window.onerror = () => window.opener.postMessage('popup-done', '*'); fetch('/api/popup').then(() => document.querySelector('button').click());</script>`,
    );
    return;
  }
  if (request.url === '/api/popup') {
    response.writeHead(200);
    response.end('popup');
    return;
  }
  if (request.url === '/api/redirect') {
    response.writeHead(302, { location: '/api/redirected' });
    response.end();
    return;
  }
  if (request.url === '/api/redirected') {
    response.writeHead(200);
    response.end('redirected');
    return;
  }
  if (request.url === '/api/conformance') {
    response.writeHead(200, {
      'set-cookie': 'server-secret=secret; Path=/',
      'content-type': 'text/plain',
    });
    response.end('response body');
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(html);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server has no TCP address');
  url = `http://127.0.0.1:${address.port}/`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

function processParent(entry: string): number | undefined {
  try {
    const status = readFileSync(`/proc/${entry}/status`, 'utf8');
    const parent = /^PPid:\s+(\d+)/m.exec(status);
    return parent ? Number(parent[1]) : undefined;
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === 'ENOENT' || error.code === 'ESRCH')
    )
      return undefined;
    throw error;
  }
}

// Linux CI counts actual descendants rather than driver wrappers; a reparented process is not counted.
function openProcesses(): number {
  if (process.platform !== 'linux') throw new Error('Process leak checks require Linux /proc');
  const parents = new Map<number, number>();
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    const parent = processParent(entry);
    if (parent !== undefined) parents.set(Number(entry), parent);
  }
  const descendants = new Set([process.pid]);
  let added = true;
  while (added) {
    added = false;
    for (const [pid, parent] of parents) {
      if (descendants.has(parent) && !descendants.has(pid)) {
        descendants.add(pid);
        added = true;
      }
    }
  }
  return descendants.size - 1;
}

const drivers = [
  ['Playwright', playwright],
  ['Puppeteer', puppeteer],
] as const;
const fixture = {
  get url() {
    return url;
  },
};
describe.each(drivers)('%s portable conformance', (_name, createDriver) => {
  const driver = createDriver();
  for (const check of runWebDriverConformance(driver, {
    fixture,
    exercise: (page) => page.goto(url),
    timeoutMs: 5000,
    openResources: openProcesses,
  })) {
    it(check.name, () => check.run(), 30_000);
  }
});

describe.each(drivers)('%s accessibility', (_name, createDriver) => {
  const driver = createDriver();
  it('counts and releases a real browser process', async () => {
    const before = openProcesses();
    const browser = await launch(driver);
    try {
      expect(openProcesses()).toBeGreaterThan(before);
    } finally {
      await browser.close();
    }
    expect(openProcesses()).toBe(before);
  }, 30_000);
  it('uses computed names and roles and respects exact matching and timeouts', async () => {
    const browser = await launch(driver);
    try {
      const page = await browser.page({ baseUrl: url });
      await page.goto('/');
      await page.locate({ by: 'label', label: 'Name' }).fill('semantic');
      await page
        .locate({ by: 'role', role: 'button', name: 'Accessible action', exact: true })
        .click();
      await page.locate({ by: 'testId', id: 'accessible' }).waitFor();
      await page
        .locate({ by: 'role', role: 'button', name: 'Explicit action', exact: true })
        .click();
      await page.locate({ by: 'testId', id: 'explicit' }).waitFor();
      await page.locate({ by: 'role', role: 'button', name: 'Computed', exact: true }).click();
      await page.locate({ by: 'testId', id: 'computed' }).waitFor();
      await page.locate({ by: 'role', role: 'button', name: 'Accessible', exact: false }).waitFor();
      await expect(
        page
          .locate({ by: 'role', role: 'button', name: 'Accessible', exact: true })
          .waitFor({ timeoutMs: 200 }),
      ).rejects.toBeDefined();
    } finally {
      await browser.close();
    }
  }, 30_000);
});

describe.each(drivers)('%s redirects and popups', (_name, createDriver) => {
  const driver = createDriver();
  it('correlates redirect responses to their requests', async () => {
    const browser = await launch(driver);
    try {
      const page = await browser.page({ baseUrl: url });
      await page.goto('/');
      await page.locate({ by: 'role', role: 'button', name: 'Follow redirect' }).click();
      await page.locate({ by: 'testId', id: 'redirected' }).waitFor();
      await waitForObserved(page.requests, ['/api/redirect', '/api/redirected']);
      await page.close();
      const events = page.requests.events();
      for (const [path, status] of [
        ['/api/redirect', 302],
        ['/api/redirected', 200],
      ] as const) {
        const request = events.find(
          (event) => event.kind === 'request' && new URL(event.url).pathname === path,
        );
        if (!request || request.kind !== 'request') throw new Error(`request missing: ${path}`);
        const response = events.find(
          (event) => event.kind === 'response' && event.id === request.id,
        );
        if (!response || response.kind !== 'response') throw new Error(`response missing: ${path}`);
        expect(response.status).toBe(status);
        expect(response.seq).toBeGreaterThan(request.seq);
      }
    } finally {
      await browser.close();
    }
  }, 30_000);
  it('observes popup navigation, requests and errors in the same context', async () => {
    const browser = await launch(driver);
    try {
      const page = await browser.page({ baseUrl: url });
      await page.goto('/');
      await page.locate({ by: 'role', role: 'button', name: 'Open popup' }).click();
      await page.locate({ by: 'testId', id: 'popup-done' }).waitFor();
      await waitForObserved(page.requests, ['/popup', '/api/popup'], 'popup error');
      await page.close();
      const events = page.requests.events();
      for (const path of ['/popup', '/api/popup']) {
        const request = events.find(
          (event) => event.kind === 'request' && new URL(event.url).pathname === path,
        );
        if (!request || request.kind !== 'request')
          throw new Error(`popup request missing: ${path}`);
        expect(
          events.some(
            (event) => event.kind === 'response' && event.id === request.id && event.status === 200,
          ),
        ).toBe(true);
      }
      expect(
        events.some((event) => event.kind === 'pageerror' && event.message.includes('popup error')),
      ).toBe(true);
    } finally {
      await browser.close();
    }
  }, 30_000);
});

describe.each(drivers)('%s observed events', (_name, createDriver) => {
  const driver = createDriver();
  it('records correlated response, failure and page error with redaction and no bodies', async () => {
    const browser = await launch(driver);
    try {
      const page = await browser.page({ baseUrl: url });
      await page.goto('/');
      await page.locate({ by: 'label', label: 'Name' }).fill('Tinfra');
      await page.locate({ by: 'role', role: 'button', name: 'Send request' }).click();
      await page.locate({ by: 'testId', id: 'result' }).waitFor();
      await page.locate({ by: 'role', role: 'button', name: 'Fail request' }).click();
      await page.locate({ by: 'testId', id: 'failed' }).waitFor();
      await page.locate({ by: 'role', role: 'button', name: 'Throw error' }).click();
      await page.locate({ by: 'testId', id: 'error' }).waitFor();
      await page.close();
      const events = page.requests.events();
      const request = events.find(
        (event) => event.kind === 'request' && event.url.endsWith('/api/conformance'),
      );
      expect(request?.kind).toBe('request');
      if (!request || request.kind !== 'request') throw new Error('request missing');
      const response = events.find((event) => event.kind === 'response' && event.id === request.id);
      expect(response?.kind).toBe('response');
      if (!response || response.kind !== 'response') throw new Error('response missing');
      expect(response.status).toBe(200);
      expect(request.headers.authorization).toBe('[redacted]');
      expect(response.headers['set-cookie']).toBe('[redacted]');
      const failedRequest = events.find(
        (event) => event.kind === 'request' && event.url.endsWith('/api/failure'),
      );
      expect(failedRequest?.kind).toBe('request');
      if (!failedRequest || failedRequest.kind !== 'request')
        throw new Error('failed request missing');
      expect(events.some((event) => event.kind === 'failed' && event.id === failedRequest.id)).toBe(
        true,
      );
      expect(
        events.some(
          (event) => event.kind === 'pageerror' && event.message.includes('fixture page error'),
        ),
      ).toBe(true);
      expect(JSON.stringify(events)).not.toContain('fixture-secret');
      expect(JSON.stringify(events)).not.toContain('server-secret');
      expect(
        events
          .filter((event) => event.kind === 'request' || event.kind === 'response')
          .every((event) => event.body === undefined),
      ).toBe(true);
      expect(
        events.every((event, index) => event.seq === index + 1 && event.evidence === 'observed'),
      ).toBe(true);
    } finally {
      await browser.close();
    }
  }, 30_000);
});

describe.each(drivers)('%s isolation and body capture', (_name, createDriver) => {
  const driver = createDriver();
  it('isolates cookies between contexts and keeps a bounded log', async () => {
    const browser = await launch(driver);
    try {
      const first = await browser.page({ baseUrl: url, observe: { capacity: 1 } });
      const second = await browser.page({ baseUrl: url });
      await first.goto('/');
      await second.goto('/');
      await first.locate({ by: 'role', role: 'button', name: 'Set cookie' }).click();
      await second.locate({ by: 'role', role: 'button', name: 'Read cookie' }).click();
      expect(await second.locate({ by: 'testId', id: 'cookie' }).text()).not.toContain(
        'private=one',
      );
      await first.locate({ by: 'role', role: 'button', name: 'Read cookie' }).click();
      expect(await first.locate({ by: 'testId', id: 'cookie' }).text()).toContain('private=one');
      await first.locate({ by: 'role', role: 'button', name: 'Send request' }).click();
      await first.locate({ by: 'testId', id: 'result' }).waitFor();
      await first.close();
      await second.close();
      expect(first.requests.events()).toHaveLength(1);
      expect(first.requests.dropped).toBeGreaterThan(0);
      expect(
        second.requests
          .events()
          .some((event) => event.kind === 'request' && event.url.endsWith('/api/conformance')),
      ).toBe(false);
    } finally {
      await browser.close();
    }
  }, 30_000);

  it('rejects unsupported bounded body capture before opening a page', async () => {
    expect(driver.bodyCapabilities).toEqual({ request: false, response: false });
    const browser = await launch(driver);
    try {
      await expect(
        browser.page({ baseUrl: url, observe: { bodies: { maxBytes: 32 } } }),
      ).rejects.toThrow(/body capture unavailable/i);
    } finally {
      await browser.close();
    }
  }, 30_000);
  it('rejects unsupported bounded body capture at the driver port', async () => {
    const browser = await driver.launch({}, { signal: new AbortController().signal });
    try {
      await expect(browser.newContext({ bodies: { maxBytes: 32 } })).rejects.toThrow(
        /body capture unavailable/i,
      );
    } finally {
      await browser.close();
    }
  }, 30_000);
});

describe.each(drivers)('%s navigation cancellation', (_name, createDriver) => {
  const driver = createDriver();
  it('rejects navigation with an already aborted signal without navigating', async () => {
    const browser = await launch(driver);
    try {
      const page = await browser.page({ baseUrl: url });
      const before = page.url();
      const controller = new AbortController();
      const reason = new Error('navigation cancelled');
      controller.abort(reason);
      await expect(page.goto('/slow', { signal: controller.signal })).rejects.toBe(reason);
      expect(page.url()).toBe(before);
      await page.close();
      expect(
        page.requests
          .events()
          .some((event) => event.kind === 'request' && event.url.endsWith('/slow')),
      ).toBe(false);
    } finally {
      await browser.close();
    }
  }, 30_000);

  it('aborts a navigation while the server is holding its response', async () => {
    const before = openProcesses();
    const browser = await launch(driver);
    try {
      const page = await browser.page({ baseUrl: url });
      const started = new Promise<void>((resolve) => {
        navigationStarted = resolve;
      });
      const controller = new AbortController();
      const navigating = page.goto('/slow', { signal: controller.signal });
      await started;
      controller.abort();
      await expect(navigating).rejects.toBeDefined();
      await page.close();
    } finally {
      navigationStarted = undefined;
      await browser.close();
    }
    expect(openProcesses()).toBe(before);
  }, 30_000);
});

describe('Puppeteer browser support', () => {
  it.each(['firefox', 'webkit'] as const)('rejects %s explicitly', async (browser) => {
    await expect(
      puppeteer().launch({ browser }, { signal: new AbortController().signal }),
    ).rejects.toThrow(new RegExp(browser, 'i'));
  });
});
