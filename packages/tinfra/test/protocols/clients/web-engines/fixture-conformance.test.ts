import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runWebDriverConformance } from '../../../../src/protocols/clients/web/driver/conformance';
import { playwright, puppeteer } from '../../../../src/protocols/clients/web-engines';
import type {
  ExchangeCapture,
  ExchangeSlot,
  WebContext,
  WebDriver,
} from '../../../../src/protocols/clients/web/driver';
import { heldReplies } from './support/held';

let url = '';
const { hold, answer } = heldReplies();
const server = createServer((request, response) => {
  if (request.url === '/api/conformance') {
    const reply = () => void response.writeHead(200).end('tinfra response');
    answer(request.method, reply);
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' });
  const update = request.url === '/?delayed=1';
  response.end(`<!doctype html><p>Ready</p><label>Name <input></label>
    <p data-testid="result">Waiting</p><button onclick="send()">Send request</button>
    <button onclick="fetch('/api/conformance', { method: 'POST', body: 'tinfra request' })">Send body</button>
    <script>async function send() {
      await fetch('/api/conformance');
      ${update ? "setTimeout(() => { document.querySelector('[data-testid=result]').textContent = document.querySelector('input').value; }, 100);" : ''}
    }</script>`);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('server has no TCP address');
  url = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe.each([
  ['Playwright', playwright],
  ['Puppeteer', puppeteer],
] as const)('%s fixture conformance', (_name, createDriver) => {
  function check(path: string, timeoutMs: number) {
    const found = runWebDriverConformance(createDriver(), {
      fixture: { url: `${url}${path}` },
      timeoutMs,
    }).find(
      (item) =>
        item.name === 'navigates, resolves semantic locators and observes correlated requests',
    );
    if (!found) throw new Error('fixture check missing');
    return found.run();
  }

  it('accepts a normalized URL and an existing result updated asynchronously', async () => {
    // The browser runs on its own clock, which the test runner's fake timers cannot control.
    await expect(check('?delayed=1', 2000)).resolves.toBeUndefined();
  }, 30_000);

  it('rejects a result that never updates within the timeout', async () => {
    let failure: unknown;
    try {
      await check('?stuck=1', 250);
    } catch (error) {
      failure = error;
    }
    if (!(failure instanceof Error) || !(failure.cause instanceof Error))
      throw new Error('expected a conformance failure with its underlying cause');
    expect(failure.cause.message).toBe('locator action did not update the page');
  }, 30_000);
});

const exchangeRules = [
  'reports each captured exchange once, with its provenance',
  'captures the bodies it declares and no other',
  'refuses a captured body over the limit',
  'delivers nothing after its capture is disposed',
] as const;

function exchangeCheck(driver: WebDriver, name: (typeof exchangeRules)[number]) {
  const checks = runWebDriverConformance(driver, { fixture: { url, hold }, timeoutMs: 5000 });
  const found = checks.find((item) => item.name === name);
  if (!found) throw new Error(`fixture check ${name} missing`);
  return found.run();
}

describe.each([
  ['Playwright', playwright()],
  ['Puppeteer', puppeteer()],
  ['Playwright Firefox', launching(playwright(), 'firefox')],
] as const)('%s exchange conformance', (_name, driver) => {
  it.each(exchangeRules)('%s', (name) => exchangeCheck(driver, name), 60_000);
});

function launching(driver: WebDriver, browser: 'firefox'): WebDriver {
  return {
    ...driver,
    launch: (options, control) => driver.launch({ ...options, browser }, control),
  };
}

/** The same driver with its pages' capture replaced, to break one rule of it. */
function capturing(
  driver: WebDriver,
  change: (capture: ExchangeCapture) => ExchangeCapture,
): WebDriver {
  const changed = (context: WebContext): WebContext => ({
    ...context,
    newPage: async () => {
      const page = await context.newPage();
      return page.exchanges ? { ...page, exchanges: change(page.exchanges) } : page;
    },
  });
  return {
    ...driver,
    launch: async (options, control) => {
      const browser = await driver.launch(options, control);
      return { ...browser, newContext: async (made) => changed(await browser.newContext(made)) };
    },
  };
}

/** Keeps listening after it was disposed. */
const neverDisposed = (capture: ExchangeCapture): ExchangeCapture => ({
  bodies: capture.bodies,
  arm: async (listener, limits) => {
    await capture.arm(listener, limits);
    return { [Symbol.asyncDispose]: () => Promise.resolve() };
  },
});

/** Reports every body cut to `length`, as if it were complete. */
const cutting =
  (length: (limit: number) => number) =>
  (capture: ExchangeCapture): ExchangeCapture => ({
    bodies: capture.bodies,
    arm: (listener, limits) => {
      const cut = (body: Uint8Array) => body.subarray(0, length(limits.maxBodyBytes));
      const wrap = (slot: ExchangeSlot): ExchangeSlot => ({
        ...slot,
        complete: ({ requestBody, responseBody, ...end }) =>
          slot.complete({
            ...end,
            ...(requestBody ? { requestBody: cut(requestBody) } : {}),
            ...(responseBody ? { responseBody: cut(responseBody) } : {}),
          }),
      });
      const started: typeof listener.started = (request) => {
        const slot = listener.started(request);
        return slot && wrap(slot);
      };
      return capture.arm(
        { started, lost: (error) => listener.lost(error) },
        { ...limits, maxBodyBytes: 1 << 20 },
      );
    },
  });

/** Claims nothing new once disposed, but still ends what was pending. */
const endsPending = (capture: ExchangeCapture): ExchangeCapture => ({
  bodies: capture.bodies,
  arm: async (listener, limits) => {
    let disposed = false;
    await capture.arm(
      {
        started: (request) => (disposed ? undefined : listener.started(request)),
        lost: (error) => listener.lost(error),
      },
      limits,
    );
    return { [Symbol.asyncDispose]: () => Promise.resolve(void (disposed = true)) };
  },
});

describe('a broken exchange capture', () => {
  it.each([
    ['delivers after dispose', neverDisposed, exchangeRules[3], 'must deliver nothing'],
    [
      'ends a pending exchange after dispose',
      endsPending,
      exchangeRules[3],
      'must deliver nothing',
    ],
    ['cuts a body over the limit', cutting((limit) => limit), exchangeRules[2], 'not cut it'],
    ['reports a prefix of a body', cutting(() => 2), exchangeRules[1], 'must give it whole'],
  ] as const)(
    'is rejected when it %s',
    async (_case, broken, name, message) => {
      await expect(exchangeCheck(capturing(playwright(), broken), name)).rejects.toThrow(message);
    },
    60_000,
  );
});
