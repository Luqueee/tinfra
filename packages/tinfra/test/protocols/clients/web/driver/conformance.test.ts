import { EventEmitter, once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { runWebDriverConformance } from '../../../../../src/protocols/clients/web';
import type { WebPage } from '../../../../../src/protocols/clients/web';
import { memoryDriver } from './memory';
import type { Faults } from './memory';

const exercise = (page: WebPage) => page.goto('http://fixture.test/');

async function failures(faults: Faults): Promise<string[]> {
  const memory = memoryDriver(faults);
  const messages: string[] = [];
  for (const check of runWebDriverConformance(memory.driver, {
    exercise,
    openResources: memory.open,
    timeoutMs: 50,
  })) {
    try {
      await check.run();
    } catch (error) {
      messages.push(error instanceof Error ? error.message : String(error));
    }
  }
  return messages;
}

describe('runWebDriverConformance', () => {
  it('passes a driver that keeps every rule', async () => {
    expect(await failures({})).toEqual([]);
  });

  it.each([
    [{ secondBrowserCloseThrows: true } as const, 'closing a browser twice must not fail'],
    [{ eventsNeverEnd: true } as const, 'closing a context must end its events'],
    [{ ignoreAbort: true } as const, 'a launch whose signal aborted must reject'],
    [{ leakOnAbort: true } as const, 'an aborted launch left 1 resource(s) open'],
    [{ shareEvents: true } as const, 'a request must not be observed by another context'],
  ])('rejects a driver that breaks a rule (%o)', async (faults, rule) => {
    expect(await failures(faults)).toContain(rule);
  });
  it('reports a broken real-page rule and releases its resources', async () => {
    const memory = memoryDriver();
    const check = runWebDriverConformance(memory.driver, {
      fixture: { url: 'http://fixture.test/' },
    }).find(
      (item) =>
        item.name === 'navigates, resolves semantic locators and observes correlated requests',
    );
    if (!check) throw new Error('fixture check missing');
    await expect(check.run()).rejects.toThrow(
      'navigates, resolves semantic locators and observes correlated requests',
    );
    expect(memory.open()).toBe(0);
  });

  // One broken driver per check; a check nobody can fail proves nothing.
  const breaking: Readonly<Record<string, Faults>> = {
    'closes a browser twice': { secondBrowserCloseThrows: true },
    'closes a context twice': { secondContextCloseThrows: true },
    'ends the events of a closed context': { eventsNeverEnd: true },
    'rejects a launch that is already aborted': { ignoreAbort: true },
    'rejects a launch aborted while pending': { ignoreAbort: true },
    'leaves nothing open after an aborted launch': { leakOnAbort: true },
    'keeps the events of one context out of another': { shareEvents: true },
    // The plain fixture has no elements, so it cannot follow the page.
    'navigates, resolves semantic locators and observes correlated requests': {},
    // Real capture is broken in the engine tests, where there is a page to click.
    'reports each captured exchange once, with its provenance': { deafCapture: true },
    'captures the bodies it declares and no other': { deafCapture: true },
    'refuses a captured body over the limit': { deafCapture: true },
    'delivers nothing after its capture is disposed': { deafCapture: true },
  };

  it('has a broken driver for every check', () => {
    const memory = memoryDriver();
    const checks = runWebDriverConformance(memory.driver, {
      exercise,
      openResources: memory.open,
      fixture: { url: 'http://fixture.test/' },
    });
    expect(checks.map(({ name }) => name).toSorted()).toEqual(Object.keys(breaking).toSorted());
  });

  it.each(Object.entries(breaking))(
    'fails "%s" for a driver that breaks it',
    async (name, faults) => {
      const memory = memoryDriver(faults);
      const check = runWebDriverConformance(memory.driver, {
        exercise,
        openResources: memory.open,
        fixture: { url: 'http://fixture.test/' },
        timeoutMs: 50,
      }).find((item) => item.name === name);
      if (!check) throw new Error(`missing check ${name}`);
      await expect(check.run()).rejects.toThrow();
    },
  );

  it('lists only the checks the options allow', () => {
    const { driver } = memoryDriver();
    const names = (options = {}) =>
      runWebDriverConformance(driver, options).map(({ name }) => name);
    expect(names()).not.toContain('keeps the events of one context out of another');
    expect(names()).not.toContain('leaves nothing open after an aborted launch');
    expect(names({ exercise, openResources: () => 0 })).toContain(
      'keeps the events of one context out of another',
    );
    expect(names({ fixture: { url: 'http://fixture.test/' } })).toContain(
      'navigates, resolves semantic locators and observes correlated requests',
    );
    expect(names()).not.toContain(
      'navigates, resolves semantic locators and observes correlated requests',
    );
  });
});
it.each([true, false])(
  'waits for delayed fixture events and releases resources (delivered: %s)',
  async (delivered) => {
    const memory = memoryDriver();
    const ready = new EventEmitter();
    const readyPromise = once(ready, 'ready');
    const driver = {
      ...memory.driver,
      async launch(...args: Parameters<typeof memory.driver.launch>) {
        const browser = await memory.driver.launch(...args);
        return {
          ...browser,
          async newContext() {
            const context = await browser.newContext();
            return {
              ...context,
              async newPage() {
                const page = await context.newPage();
                return {
                  ...page,
                  locate: () => ({
                    click: async () => {},
                    fill: async () => {},
                    waitFor: async () => {},
                    text: async () => {
                      ready.emit('ready');
                      return 'Tinfra';
                    },
                  }),
                };
              },
            };
          },
        };
      },
    };
    const check = runWebDriverConformance(driver, {
      fixture: { url: 'http://fixture.test/' },
      timeoutMs: delivered ? 2000 : 500,
    }).find(
      (item) =>
        item.name === 'navigates, resolves semantic locators and observes correlated requests',
    );
    if (!check) throw new Error('fixture check missing');
    const result = check.run();
    await readyPromise;
    await setImmediate();
    expect(memory.open()).toBe(2);
    if (delivered) {
      const request = {
        id: 'fixture',
        method: 'GET',
        url: 'http://fixture.test/api/conformance',
        headers: {},
      };
      memory.emit({ ...request, kind: 'request', resource: 'fetch' });
      memory.emit({ ...request, kind: 'response', status: 200 });
      await expect(result).resolves.toBeUndefined();
    } else {
      await expect(result).rejects.toThrow(
        'navigates, resolves semantic locators and observes correlated requests',
      );
    }
    expect(memory.open()).toBe(0);
  },
);

describe('a deaf capture', () => {
  // The general case above accepts any failure: a deaf capture must fail for being deaf.
  it.each([
    [
      'reports each captured exchange once, with its provenance',
      'a capture must end the exchange it claimed',
    ],
    ['captures the bodies it declares and no other', 'a capture must end the exchange it claimed'],
    ['refuses a captured body over the limit', 'a capture must end the exchange it claimed'],
    ['delivers nothing after its capture is disposed', 'a disposed capture must deliver nothing'],
  ])('fails "%s" because the capture is deaf', async (name, rule) => {
    const memory = memoryDriver({ deafCapture: true });
    const check = runWebDriverConformance(memory.driver, {
      fixture: { url: 'http://fixture.test/', hold: () => () => undefined },
      timeoutMs: 50,
    }).find((item) => item.name === name);
    if (!check) throw new Error(`missing check ${name}`);
    await expect(check.run()).rejects.toThrow(rule);
  });
});
