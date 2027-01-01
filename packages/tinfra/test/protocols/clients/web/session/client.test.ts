import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { tinfra } from '../../../../../src';
import { external } from '../../../../../src/infrastructure';
import type { WebClient } from '../../../../../src/protocols/clients/web';
import { web } from '../../../../../src/protocols/clients/web';
import { fakeSite, project } from './fake-site';

interface Page {
  readonly elements: Readonly<Record<string, { readonly locator: object }>>;
}
type Model = Readonly<Record<'home' | 'panel' | 'login' | 'dashboard' | 'newUser', Page>> & {
  readonly user: Page & { readonly route: { readonly parameters: readonly ['id'] } };
};
type Client = WebClient<unknown, Model>;

// The deadlines under test are the product's own timers, so the tests use short real ones.

const outputs = { url: 'http://localhost:3000' };
const never = () => new AbortController().signal;

/** Opens the binding the way the runtime does: one handle, then the client of a test. */
async function bound(faults: Parameters<typeof fakeSite>[0] = {}, signal = never()) {
  const site = fakeSite(faults);
  const files = await project();
  const factory = web.bind(site.driver);
  const handle = await factory(outputs, files.context());
  const client = factory.scoped(handle, { signal });
  if (!modeled<Client>(client)) throw new Error('not a web client');
  return {
    ...site,
    files,
    factory,
    handle,
    client,
    async [Symbol.asyncDispose]() {
      await client[Symbol.asyncDispose]();
      await handle[Symbol.asyncDispose]();
      await files[Symbol.asyncDispose]();
    },
  };
}

it('launches on the first open and keeps one browser for every test of the binding', async () => {
  await using site = await bound();
  expect(site.memory.open()).toBe(0);
  const other = site.factory.scoped(site.handle, { signal: never() });
  await Promise.all([site.client.open(), other.open(), site.client.open()]);
  expect(site.state.launches).toBe(1);
  expect(site.memory.open()).toBe(4);
  await site.client[Symbol.asyncDispose]();
  expect(site.memory.open()).toBe(2);
  expect(site.memory.closedContexts()).toBe(2);
  await site.handle[Symbol.asyncDispose]();
  expect(site.memory.open()).toBe(0);
});

it('forgets a launch that failed', async () => {
  const site = fakeSite();
  await using files = await project();
  let fail = true;
  const factory = web.bind({
    ...site.driver,
    launch: (options, context) =>
      fail ? Promise.reject(new Error('no browser')) : site.driver.launch(options, context),
  });
  const handle = await factory(outputs, files.context());
  await expect(handle.open()).rejects.toThrow('no browser');
  fail = false;
  await handle.open();
  await handle[Symbol.asyncDispose]();
  expect(site.memory.open()).toBe(0);
});

it('needs a model only to open a page by name', async () => {
  await using site = await bound();
  await rm(join(site.files.root, '.tinfra'), { recursive: true });
  await site.client.open();
  expect(site.state.navigations).toEqual(['/']);
  await expect(site.client.open('login')).rejects.toThrow('run tinfra generate site');
});

it('rejects a binding without the endpoint, and a handle of another binding', async () => {
  await using site = await bound();
  await expect(site.factory({}, site.files.context())).rejects.toThrow('needs the output "url"');
  const other = web.bind(fakeSite().driver);
  expect(() => other.scoped(site.handle, { signal: never() })).toThrow('Not a client');
});

const speaking = (protocol: string) => external({ url: 'x' }, { endpoints: { url: { protocol } } });

it('refuses an override whose endpoint the web client cannot use', async () => {
  const site = tinfra.bind('site', speaking('http'), { client: web.bind(fakeSite().driver) });
  // A protocol known only as text passes the types, so planning has to refuse it.
  await expect(site.with({ site: speaking('tcp') }).start({ needs: ['site'] })).rejects.toThrow(
    'it needs the http endpoint "url", and the resource declares it as tcp',
  );
});

it('closes the context when a page cannot be created or is not the one asked for', async () => {
  await using broken = await bound({ newPageFails: true });
  await expect(broken.client.open('login')).rejects.toThrow('newPage failed');
  expect(broken.memory.open()).toBe(1);

  await using site = await bound();
  site.state.redirects['/dashboard'] = '/login?next=secret';
  await expect(site.client.open('dashboard', { timeoutMs: 100 })).rejects.toThrow(
    'did not reach web page "dashboard" within 100ms; it is at /login',
  );
  expect(site.memory.open()).toBe(1);
});

it('recognizes a transition without navigating and refuses the view it replaced', async () => {
  await using site = await bound();
  const login = await site.client.open('login');
  await login.ui['loginTitle']?.text();
  site.state.transition = { url: 'http://localhost:3000/dashboard', reads: 3 };
  const dashboard = await login.at('dashboard', { timeoutMs: 2000 });
  expect(site.state.navigations).toEqual(['/login']);
  await expect(login.ui['loginTitle']?.text()).rejects.toThrow('stale');
  expect(await dashboard.ui['dashboardTitle']?.text()).toContain('dashboardTitle');
  const user = await dashboard.goto('user', { id: 'a b/c' });
  expect(site.state.navigations.at(-1)).toBe('/users/a%20b%2Fc');
  expect(site.state.launches).toBe(1);
  expect(site.memory.open()).toBe(2);
  await expect(dashboard.ui['dashboardTitle']?.text()).rejects.toThrow('stale');
  await user.close();
  expect(site.memory.open()).toBe(1);
});

it('refuses parameters that do not name the page', async () => {
  await using site = await bound();
  const home = await site.client.open('login');
  await expect(home.goto('user', { id: '' })).rejects.toThrow('non-empty string');
  await expect(home.goto('user', { id: '..' })).rejects.toThrow('non-empty string');
  await expect(home.goto('user', { id: '1', other: '2' } as { id: string })).rejects.toThrow(
    'no parameter other',
  );
  await home.goto('user', { id: '1' });
  await expect(home.at('user', { id: '2' }, { timeoutMs: 60 })).rejects.toThrow('did not reach');
});

it('tells two pages of one address apart by their marker, or refuses', async () => {
  await using site = await bound();
  const login = await site.client.open('login');
  site.state.url = 'http://localhost:3000/';
  await expect(login.at('home')).rejects.toThrow('cannot be told apart from "panel"');
  await expect(login.at('panel', { timeoutMs: 60 })).rejects.toThrow('did not reach');
  site.state.present.add('panelTitle');
  const panel = await login.at('panel');
  await panel.ui['panelTitle']?.text();
  site.state.present.delete('panelTitle');
  await expect(panel.ui['panelTitle']?.text()).rejects.toThrow('stale');
  site.state.url = 'http://localhost:3000/users/new';
  await expect(panel.at('user', { id: 'new' })).rejects.toThrow('from "newUser"');
});

it('waits for the text within one deadline and stops with the test', async () => {
  const test = new AbortController();
  await using site = await bound({}, test.signal);
  const login = await site.client.open('login');
  const title = login.ui['loginTitle'];
  await title?.waitFor({ text: 'loginTitle text', timeoutMs: 500 });
  await expect(title?.waitFor({ text: 'other', timeoutMs: 120 })).rejects.toThrow(
    'did not show the expected text within 120ms',
  );
  const cancelled = new AbortController();
  const waiting = title?.waitFor({ text: 'other', signal: cancelled.signal });
  cancelled.abort(new Error('caller stopped'));
  await expect(waiting).rejects.toThrow('caller stopped');
  const pending = title?.waitFor({ text: 'other' });
  test.abort(new Error('test ended'));
  await expect(pending).rejects.toThrow('test ended');
  await expect(site.client.open()).rejects.toThrow('test ended');
});

it('spends one budget on navigating and recognizing', async () => {
  await using site = await bound();
  const home = await site.client.open('login');
  site.state.slowMs = 400;
  site.state.redirects['/dashboard'] = '/login';
  const started = performance.now();
  await expect(home.goto('dashboard', { timeoutMs: 600 })).rejects.toThrow('within 600ms');
  // Two budgets would take a second; one ends with the call's 600ms.
  expect(performance.now() - started).toBeLessThan(900);
});

it('replaces a browser that is gone, and keeps one that only failed to open a page', async () => {
  const site = fakeSite();
  await using files = await project();
  let dead = false;
  let broken = false;
  const factory = web.bind({
    ...site.driver,
    async launch(options, context) {
      const browser = await site.driver.launch(options, context);
      const generation = site.state.launches;
      return {
        ...browser,
        async newContext() {
          if (dead && generation === 1) throw new Error('Connection closed');
          const isolated = await browser.newContext();
          if (!broken) return isolated;
          return { ...isolated, newPage: () => Promise.reject(new Error('no page')) };
        },
      };
    },
  });
  await using handle = await factory(outputs, files.context());
  await handle.open();
  broken = true;
  await expect(handle.open()).rejects.toThrow('no page');
  broken = false;
  dead = true;
  await expect(handle.open()).rejects.toThrow('has closed or crashed');
  await handle.open();
  expect(site.state.launches).toBe(2);
});

it('reports every failure of closing a client', async () => {
  const site = fakeSite();
  await using files = await project();
  const factory = web.bind({
    ...site.driver,
    async launch(options, context) {
      const browser = await site.driver.launch(options, context);
      return {
        ...browser,
        async newContext() {
          const isolated = await browser.newContext();
          return { ...isolated, close: () => Promise.reject(new Error('context stuck')) };
        },
        close: () => Promise.reject(new Error('browser stuck')),
      };
    },
  });
  const handle = await factory(outputs, files.context());
  await handle.open();
  const failure: unknown = await Promise.resolve(handle[Symbol.asyncDispose]()).catch(
    (error: unknown) => error,
  );
  expect(failure).toBeInstanceOf(AggregateError);
  const causes = failure instanceof AggregateError ? failure.errors.map(String) : [];
  expect(causes.join(' ')).toMatch(/context stuck[\s\S]*browser stuck/);
});

/** The types a project view gives a client; the value is the same. */
function modeled<Typed extends object>(client: object | Typed): client is Typed {
  return 'open' in client;
}
