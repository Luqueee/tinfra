import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { generateWebModel, writeArtifacts } from '../../../../../src/artifacts';
import type { Locator, WebDriver } from '../../../../../src/protocols/clients/web';
import { memoryDriver } from '../driver/memory';
import type { Faults, Native } from '../driver/memory';

const declared = { kind: 'declared', source: 'web.json' } as const;
const text = (id: string) => ({ id, provenance: declared, locator: { by: 'testId', id } }) as const;

function page(id: string, path: string, extra: object = {}) {
  return { id, path, provenance: declared, elements: [text(`${id}Title`)], ...extra };
}

const userRoute = { pattern: '/users/:id', parameters: ['id'] };

const contract = {
  version: 1,
  protocol: 'web',
  pages: [
    page('home', '/'),
    page('panel', '/', { marker: 'panelTitle' }),
    page('login', '/login'),
    page('dashboard', '/dashboard'),
    page('user', '/users/:id', { route: userRoute }),
    page('newUser', '/users/new'),
  ],
};

/** A project with the generated model of the binding `site`. */
export async function project() {
  const root = await mkdtemp(join(tmpdir(), 'tinfra-web-client-'));
  const directory = join(root, '.tinfra', 'site');
  await mkdir(directory, { recursive: true });
  const bytes = new TextEncoder().encode(JSON.stringify(contract));
  await writeFile(join(root, 'web.json'), bytes);
  await writeArtifacts(generateWebModel({ id: 'web.json', bytes }), directory);
  return {
    root,
    context: (signal: AbortSignal = new AbortController().signal) => ({
      binding: 'site',
      signal,
      outputRoot: '.tinfra',
      outputProject: root,
    }),
    [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
  };
}

export interface Site {
  /** Where the tab is; a test moves it to imitate a transition the application makes. */
  url: string;
  /** A transition that lands only after the address has been read this many times. */
  transition?: { readonly url: string; reads: number } | undefined;
  /** Where a navigation to a path ends up instead. */
  readonly redirects: Record<string, string>;
  readonly present: Set<string>;
  readonly navigations: string[];
  readonly acted: string[];
  launches: number;
  /** How long a navigation takes. */
  slowMs?: number;
}

const name = (locator: Locator) => (locator.by === 'testId' ? locator.id : locator.by);

function element(state: Site, locator: Locator) {
  const act = (what: string) => {
    state.acted.push(`${what} ${name(locator)}`);
    return Promise.resolve();
  };
  return {
    click: () => act('click'),
    fill: () => act('fill'),
    text: () => Promise.resolve(` ${name(locator)} text `),
    waitFor: () =>
      state.present.has(name(locator)) ? Promise.resolve() : Promise.reject(new Error('absent')),
  };
}

function address(state: Site) {
  const { transition } = state;
  if (transition && transition.reads-- === 0) state.url = transition.url;
  return state.url;
}

/** The memory driver with pages that have an address and elements. */
export function fakeSite(faults: Faults = {}) {
  const memory = memoryDriver(faults);
  const state: Site = {
    url: 'about:blank',
    redirects: {},
    present: new Set(),
    navigations: [],
    acted: [],
    launches: 0,
  };
  const driver: WebDriver<Native> = {
    ...memory.driver,
    async launch(options, context) {
      state.launches += 1;
      const browser = await memory.driver.launch(options, context);
      return {
        ...browser,
        async newContext() {
          const isolated = await browser.newContext();
          return {
            ...isolated,
            async newPage() {
              return {
                ...(await isolated.newPage()),
                goto(url: string) {
                  const path = new URL(url).pathname;
                  state.url = new URL(state.redirects[path] ?? url, url).href;
                  state.navigations.push(path);
                  return state.slowMs ? setTimeout(state.slowMs) : Promise.resolve();
                },
                url: () => address(state),
                locate: (locator: Locator) => element(state, locator),
              };
            },
          };
        },
      };
    },
  };
  return { driver, state, memory };
}
