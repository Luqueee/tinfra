import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveWebDiscovery } from 'tinfra/codegen';
import { chromium } from 'playwright-core';
import { wrapPage as wrapPlaywrightPage } from '../../../../../src/protocols/clients/web-engines/playwright/page';
import { observeWebAdapter, playwright, puppeteer } from '../../../../../src/protocols/clients/web';

let appUrl = '';
let externalUrl = '';
let postCount = 0;
let externalCount = 0;
let slowStarted: { readonly path: string; readonly resolve: () => void } | undefined;
const requested: string[] = [];
let clicks = 0;
const external = createServer((_request, response) => {
  externalCount += 1;
  response.end('external');
});
function scopedFixture(request: IncomingMessage, response: ServerResponse): boolean {
  if (request.url === '/shadow-open' || request.url === '/shadow-closed') {
    const mode = request.url.endsWith('open') ? 'open' : 'closed';
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(
      `<button>Unique</button><button>Duplicate scope</button><div data-testid="before"></div><div data-testid="unique-id"></div><div id="host"></div><div data-testid="after"></div><script>document.querySelector("#host").attachShadow({mode:"${mode}"}).innerHTML='<button>Duplicate scope</button><button>Shadow only</button><div data-testid="before"></div><div data-testid="after"></div>'</script>`,
    );
    return true;
  }
  if (request.url === '/frame') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<iframe srcdoc="<button>Nested scope</button>"></iframe>');
    return true;
  }
  if (request.url === '/privacy') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(
      '<button aria-label="Public">OK</button><button aria-label="private-name">Private</button><a href="/private%2Dname">Hidden</a><script>fetch("/post", { method: "POST", body: "private-body" });</script>',
    );
    return true;
  }
  return false;
}

const app = createServer((request, response) => {
  if (request.url) requested.push(request.url);
  if (scopedFixture(request, response)) return;
  if (request.url === '/post') {
    postCount += 1;
    response.end('ok');
    return;
  }
  const slow = slowStarted;
  if (slow && request.url === slow.path) {
    slow.resolve();
    return;
  }
  if (request.url === '/click') {
    clicks += 1;
    response.end('ok');
    return;
  }
  if (request.url === '/set-cookie') {
    response.setHeader('set-cookie', 'private=one; Path=/');
    response.end('ok');
    return;
  }
  if (request.url === '/cookie-check') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(
      `<script>document.write('<div role="button" aria-label="' + (document.cookie ? 'shared' : 'isolated') + '"></div>')</script>`,
    );
    return;
  }
  if (request.url === '/redirect') {
    response.writeHead(302, { location: externalUrl });
    response.end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(`<!doctype html><button>Duplicate</button><button>Duplicate</button>
    <div role="button" aria-label="Known" onclick="fetch('/click')"></div>
    <div role="button" aria-label="Second"></div>
    <form aria-label="Profile"><label for="user">User</label><input id="user"><label for="choice">Choice</label><select id="choice"><option>One</option></select><button onclick="fetch('/click')">Save</button></form>
    <input type="password" aria-label="Password"><button aria-labelledby="named">Ambiguous</button>
    <div role="button" aria-label="Not the name" aria-labelledby="named"></div><span id="named">Actual</span>
    <span id="unique">Computed name</span><button aria-labelledby="unique">ignored</button><button aria-label="  Spaced   Name  ">ignored</button>
    <div role="unknown" aria-label="Unknown"></div><div hidden role="button" aria-label="Hidden"></div>
    <a href="/next?secret=link-secret#fragment-secret">Next</a><a href="/redirect">Redirect</a><a href="${externalUrl}">Outside</a>
    <script>fetch('/post', { method: 'POST' });</script><img alt="Landscape" src="${externalUrl}">`);
});
async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No TCP address');
  return `http://127.0.0.1:${address.port}/`;
}
beforeAll(async () => {
  externalUrl = await listen(external);
  appUrl = await listen(app);
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    app.close((error) => (error ? reject(error) : resolve())),
  );
  await new Promise<void>((resolve, reject) =>
    external.close((error) => (error ? reject(error) : resolve())),
  );
});

const engines = [
  ['Playwright', playwright],
  ['Puppeteer', puppeteer],
] as const;
describe.each(engines)('%s observation', (_name, engine) => {
  it('observes conservative facts and natural POST and external traffic without interaction', async () => {
    const beforePost = postCount;
    const beforeExternal = externalCount;
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(engine(), {
          target: `${appUrl}#target-fragment`,
          consent: () => true,
        }),
      ],
      { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
    );
    const values = result.evidence
      .filter((fact) => fact.kind === 'element')
      .map((fact) => fact.value);
    expect(values).toContainEqual({ role: 'button', name: 'Known' });
    expect(values).toContainEqual({ role: 'form', name: 'Profile' });
    expect(values).toContainEqual({ role: 'textbox', name: 'User', control: 'textInput' });
    expect(values).toContainEqual({ role: 'combobox', name: 'Choice' });
    expect(values).toContainEqual({ role: 'button', name: 'Save' });
    expect(values).toContainEqual({ role: 'img', name: 'Landscape' });
    expect(values).toContainEqual({ role: 'button', name: 'Computed name' });
    expect(values).toContainEqual({ role: 'button', name: ' Spaced Name ' });
    expect(values).toContainEqual({ role: 'link', name: 'Next' });
    expect(values).not.toContainEqual({ role: 'textbox', name: 'Password' });
    expect(values).not.toContainEqual({ role: 'button', name: 'Ambiguous' });
    expect(values).not.toContainEqual({ role: 'button', name: 'Not the name' });
    expect(values).not.toContainEqual({ role: 'button', name: 'Hidden' });
    expect(values).not.toContainEqual({ role: 'button', name: 'Duplicate' });
    expect(values).not.toContainEqual({ role: 'button', name: 'Actual' });
    expect(result.diagnostics.map((item) => item.code)).toContain('WEB-LOCATOR-AMBIGUOUS');
    expect(result.diagnostics.map((item) => item.code)).toContain('WEB-SEMANTICS-INCOMPLETE');
    expect(postCount).toBeGreaterThan(beforePost);
    expect(externalCount).toBeGreaterThan(beforeExternal);
    expect(clicks).toBe(0);
    expect(result.diagnostics.map((item) => item.code)).toContain('WEB-EXTERNAL-REDIRECT');
    expect(result.evidence.every((fact) => fact.provenance.kind === 'observed')).toBe(true);
    expect(result.evidence.every((fact) => fact.provenance.source.startsWith(appUrl))).toBe(true);
    expect(JSON.stringify(result)).not.toContain('target-fragment');
    expect(requested).toContain('/next?secret=link-secret');
    expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-QUERY-VARIANT-OMITTED');
    expect(JSON.stringify(result)).not.toContain('link-secret');
    expect(JSON.stringify(result)).not.toContain('fragment-secret');
    expect(app.listening).toBe(true);
  }, 30_000);
  it('omits protected names and links while normal page requests continue', async () => {
    const beforePost = postCount;
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(engine(), {
          target: `${appUrl}privacy`,
          containsProtected: (text) => decodeURIComponent(text).includes('private-name'),
          consent: () => true,
        }),
      ],
      { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
    );
    expect(postCount).toBeGreaterThan(beforePost);
    expect(JSON.stringify(result)).not.toContain('private-name');
    expect(JSON.stringify(result)).not.toContain('private-body');
    expect(
      result.evidence.some(
        (fact) => fact.kind === 'element' && JSON.stringify(fact.value).includes('Public'),
      ),
    ).toBe(true);
    expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-PROTECTED-OMITTED');
  }, 30_000);
  it('reports page, link and depth limits rather than complete coverage', async () => {
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(engine(), {
          target: appUrl,
          limits: { pages: 1, links: 1, depth: 0 },
          consent: () => true,
        }),
      ],
      { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
    );
    const codes = result.diagnostics.map((item) => item.code);
    expect(codes).toContain('WEB-LINK-LIMIT');
    expect(codes).toContain('WEB-DEPTH-LIMIT');
    expect(codes).toContain('WEB-SEMANTICS-INCOMPLETE');
  }, 30_000);
});

describe.each(engines)('%s query-dependent observation', (_name, engine) => {
  it('omits a query-dependent entry page while preserving navigation and redacting its URL', async () => {
    const beforeRequests = requested.length;
    const beforePost = postCount;
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(engine(), {
          target: `${appUrl}?token=target-secret#target-fragment`,
          consent: () => true,
        }),
      ],
      { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
    );
    expect(requested.slice(beforeRequests)).toContain('/?token=target-secret');
    expect(postCount).toBeGreaterThan(beforePost);
    expect(result.evidence.filter(({ kind }) => kind === 'page' || kind === 'element')).toEqual([]);
    expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-QUERY-VARIANT-OMITTED');
    expect(JSON.stringify(result)).not.toContain('target-secret');
    expect(JSON.stringify(result)).not.toContain('target-fragment');
  }, 30_000);
});

describe.each(engines)('%s observation scopes', (name, engine) => {
  it.each(['shadow-open', 'shadow-closed'])(
    'reports partial %s coverage while verifying native locator uniqueness',
    async (path) => {
      const result = await resolveWebDiscovery(
        [observeWebAdapter(engine(), { target: `${appUrl}${path}`, consent: () => true })],
        { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
      );
      const values = result.evidence
        .filter((fact) => fact.kind === 'element')
        .map((fact) => fact.value);
      const ambiguous = path === 'shadow-open' || name === 'Puppeteer';
      expect(values).toContainEqual({ role: 'button', name: 'Unique' });
      expect(values).not.toContainEqual({ role: 'button', name: 'Shadow only' });
      expect(values).not.toContainEqual({ testId: 'before' });
      expect(values).not.toContainEqual({ testId: 'unique-id' });
      expect(values).not.toContainEqual({ testId: 'after' });
      if (ambiguous) {
        expect(values).not.toContainEqual({ role: 'button', name: 'Duplicate scope' });
        expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-LOCATOR-AMBIGUOUS');
      } else {
        expect(values).toContainEqual({ role: 'button', name: 'Duplicate scope' });
      }
      expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-SEMANTICS-INCOMPLETE');
    },
    30_000,
  );
  it('fails inconclusively for frames', async () => {
    await expect(
      resolveWebDiscovery(
        [observeWebAdapter(engine(), { target: `${appUrl}frame`, consent: () => true })],
        { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
      ),
    ).rejects.toThrow(/cannot establish uniqueness/i);
  }, 30_000);
});

it.each(['firefox', 'webkit'])(
  'rejects discovery for unvalidated %s without changing ordinary browsing',
  async (engine) => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent('<button>Still usable</button>');
      const browserView = new Proxy(browser, {
        get: (_target, key) => (key === 'browserType' ? () => ({ name: () => engine }) : undefined),
      });
      const contextView = new Proxy(page.context(), {
        get: (_target, key) => (key === 'browser' ? () => browserView : undefined),
      });
      const pageView = new Proxy(page, {
        get: (_target, key) => (key === 'context' ? () => contextView : undefined),
      });
      await expect(
        wrapPlaywrightPage(pageView).enumerate({ elements: 10, links: 10 }),
      ).rejects.toThrow(`unsupported for browser engine ${engine}`);
      expect(await page.getByRole('button', { name: 'Still usable' }).count()).toBe(1);
    } finally {
      await browser.close();
    }
  },
  30_000,
);

describe.each(engines)('%s observation limits and isolation', (_name, engine) => {
  it('reports page and element truncation', async () => {
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(engine(), {
          target: appUrl,
          limits: { pages: 1, elements: 1 },
          consent: () => true,
        }),
      ],
      { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
    );
    const codes = result.diagnostics.map((item) => item.code);
    expect(codes).toContain('WEB-PAGE-LIMIT');
    expect(codes).toContain('WEB-ELEMENT-LIMIT');
    expect(result.evidence.filter((fact) => fact.kind === 'element')).toEqual([]);
    expect(result.diagnostics.find((item) => item.code === 'WEB-ELEMENT-LIMIT')?.message).toContain(
      'uniqueness is inconclusive',
    );
  }, 30_000);

  it('isolates context cookies', async () => {
    const browser = await engine().launch({}, { signal: new AbortController().signal });
    try {
      const first = await browser.newContext();
      const second = await browser.newContext();
      await (await first.newPage()).goto(`${appUrl}set-cookie`);
      const page = await second.newPage();
      await page.goto(`${appUrl}cookie-check`);
      expect((await page.enumerate({ elements: 10, links: 10 })).elements).toContainEqual({
        role: 'button',
        name: 'isolated',
      });
    } finally {
      await browser.close();
    }
  }, 30_000);
});

describe.each(engines)('%s observation cleanup', (_name, engine) => {
  it('closes its dedicated browser when the observation deadline expires', async () => {
    const original = engine();
    let closed = 0;
    const driver = {
      ...original,
      launch: async (...args: Parameters<typeof original.launch>) => {
        const browser = await original.launch(...args);
        return {
          ...browser,
          close: async () => {
            closed += 1;
            await browser.close();
          },
        };
      },
    };
    const navigationStarted = new Promise<void>((resolve) => {
      slowStarted = { path: '/slow', resolve };
    });
    const result = resolveWebDiscovery(
      [
        observeWebAdapter(driver, {
          target: `${appUrl}slow`,
          limits: { timeMs: 2000 },
          consent: () => true,
        }),
      ],
      { cwd: '.', signal: new AbortController().signal, levelCap: 'N0' },
    );
    await navigationStarted;
    const discovery = await result;
    slowStarted = undefined;
    expect(discovery.diagnostics.map(({ code }) => code)).toContain('WEB-TIME-LIMIT');
    expect(closed).toBe(1);
    expect(app.listening).toBe(true);
  }, 30_000);

  it('cancels a pending navigation and closes its dedicated browser', async () => {
    const original = engine();
    let closed = 0;
    const driver = {
      ...original,
      launch: async (...args: Parameters<typeof original.launch>) => {
        const browser = await original.launch(...args);
        return {
          ...browser,
          close: async () => {
            closed += 1;
            await browser.close();
          },
        };
      },
    };
    const pending = new Promise<void>((resolve) => {
      slowStarted = { path: '/slow', resolve };
    });
    const controller = new AbortController();
    const result = resolveWebDiscovery(
      [observeWebAdapter(driver, { target: `${appUrl}slow`, consent: () => true })],
      { cwd: '.', signal: controller.signal, levelCap: 'N0' },
    );
    await pending;
    controller.abort(new Error('cancelled'));
    await expect(result).rejects.toBeDefined();
    slowStarted = undefined;
    expect(closed).toBe(1);
    expect(app.listening).toBe(true);
  }, 30_000);
});
