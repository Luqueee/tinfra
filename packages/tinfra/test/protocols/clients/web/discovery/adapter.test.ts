import { describe, expect, it } from 'vitest';
import { resolveWebDiscovery } from 'tinfra/codegen';
import { observeWebAdapter } from '../../../../../src/protocols/clients/web';
import { memoryDriver } from '../driver/memory';

const context = () => ({ cwd: '.', signal: new AbortController().signal, levelCap: 'N0' as const });

function pagesDriver(
  facts: (url: string) => {
    elements: { role: string; name: string }[];
    testIds?: { id: string; role?: string; name?: string }[];
    links: string[];
  },
) {
  const memory = memoryDriver();
  const visited: string[] = [];
  const driver = {
    ...memory.driver,
    launch: async (...args: Parameters<typeof memory.driver.launch>) => {
      const browser = await memory.driver.launch(...args);
      return {
        ...browser,
        newContext: async () => {
          const opened = await browser.newContext();
          return {
            ...opened,
            newPage: async () => {
              const page = await opened.newPage();
              return {
                ...page,
                goto: async (url: string, options?: { readonly signal?: AbortSignal }) => {
                  visited.push(url);
                  await page.goto(url, options);
                },
                enumerate: async () => ({
                  ...facts(page.url()),
                  elementsTruncated: false,
                  linksTruncated: false,
                }),
              };
            },
          };
        },
      };
    },
  };
  return { driver, visited };
}

async function inspectSemanticElements(elements: { role: string; name: string }[]) {
  const { driver } = pagesDriver(() => ({ elements, links: [] }));
  return resolveWebDiscovery(
    [
      observeWebAdapter(driver, {
        target: 'http://example.test/',
        consent: () => true,
      }),
    ],
    context(),
  );
}

describe('consent error propagation', () => {
  it('preserves the original error from the consent callback', async () => {
    const refusal = new Error('Live web observation needs explicit terminal consent');
    const memory = memoryDriver();
    const result = resolveWebDiscovery(
      [
        observeWebAdapter(memory.driver, {
          target: 'http://example.test/',
          consent: () => {
            throw refusal;
          },
        }),
      ],
      context(),
    );
    await expect(result).rejects.toBe(refusal);
  });
});

describe('live discovery traversal identity', () => {
  it('does not spend page or depth limits on self-fragments', async () => {
    const { driver, visited } = pagesDriver((url) => ({
      elements: [],
      links: new URL(url).pathname === '/start' ? ['#one', '#two', '/next#section'] : ['#leaf'],
    }));
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(driver, {
          target: 'http://example.test/start#initial',
          limits: { pages: 2, depth: 1 },
          consent: () => true,
        }),
      ],
      context(),
    );
    expect(visited).toEqual([
      'http://example.test/start#initial',
      'http://example.test/next#section',
    ]);
    expect(result.evidence.filter((fact) => fact.kind === 'page')).toHaveLength(2);
    expect(result.diagnostics.map((item) => item.code)).not.toContain('WEB-PAGE-LIMIT');
    expect(result.diagnostics.map((item) => item.code)).not.toContain('WEB-DEPTH-LIMIT');
  });

  it('omits query-only states without losing the canonical page or exposing queries', async () => {
    const { driver, visited } = pagesDriver((url) => {
      const variant = new URL(url).searchParams.get('secret');
      return {
        elements: [{ role: 'button', name: variant ? 'Variant' : 'Canonical' }],
        links: variant ? [] : ['/?secret=one', '/item?secret=two'],
      };
    });
    const result = await resolveWebDiscovery(
      [
        observeWebAdapter(driver, {
          target: 'http://example.test/',
          limits: { pages: 3 },
          consent: () => true,
        }),
      ],
      context(),
    );
    expect(visited).toEqual([
      'http://example.test/',
      'http://example.test/?secret=one',
      'http://example.test/item?secret=two',
    ]);
    const pages = result.evidence.filter((fact) => fact.kind === 'page');
    const elements = result.evidence.filter((fact) => fact.kind === 'element');
    expect(pages).toHaveLength(1);
    expect(elements.map((fact) => fact.value)).toEqual([{ role: 'button', name: 'Canonical' }]);
    expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-QUERY-VARIANT-OMITTED');
    expect(result.conflicts).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('secret');
  });
  it('does not turn a query-only entry point into a canonical route', async () => {
    const { driver } = pagesDriver(() => ({
      elements: [{ role: 'button', name: 'Variant only' }],
      links: [],
    }));
    const result = await resolveWebDiscovery(
      [observeWebAdapter(driver, { target: 'http://example.test/?lang=es', consent: () => true })],
      context(),
    );
    expect(result.evidence.filter(({ kind }) => kind === 'page' || kind === 'element')).toEqual([]);
    expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-QUERY-VARIANT-OMITTED');
    expect(JSON.stringify(result)).not.toContain('lang');
  });
  it('omits ambiguous semantic locators and gives unique locators deterministic identities', async () => {
    const elements = [
      { role: 'button', name: 'Save' },
      { role: 'link', name: 'Help' },
      { role: 'button', name: 'Save' },
    ];
    const first = await inspectSemanticElements(elements);
    const second = await inspectSemanticElements(elements.toReversed());
    const facts = first.evidence
      .filter((fact) => fact.kind === 'element')
      .map((fact) => [fact.subject, fact.value] as const)
      .toSorted(([left], [right]) => left.localeCompare(right));
    const otherFacts = second.evidence
      .filter((fact) => fact.kind === 'element')
      .map((fact) => [fact.subject, fact.value] as const)
      .toSorted(([left], [right]) => left.localeCompare(right));
    expect(facts).toEqual(otherFacts);
    expect(facts.map(([, value]) => value)).toEqual([{ role: 'link', name: 'Help' }]);
    expect(first.diagnostics.map(({ code }) => code)).toContain('WEB-LOCATOR-AMBIGUOUS');
  });
});

it('preserves distinct separator-containing names and reports duplicates', async () => {
  const source = 'http://example.test/first-element-page';
  const elements = [
    { role: 'button', name: 'first-element-action' },
    { role: 'link', name: 'second-element-action' },
    { role: 'button', name: 'duplicate-element-action' },
    { role: 'button', name: 'duplicate-element-action' },
  ];
  const { driver } = pagesDriver(() => ({ elements, links: [] }));
  const result = await resolveWebDiscovery(
    [observeWebAdapter(driver, { target: source, consent: () => true })],
    context(),
  );
  expect(result.evidence.filter(({ kind }) => kind === 'element')).toEqual(
    elements.slice(0, 2).map((value) => ({
      kind: 'element',
      subject: `${source}#page-0-element-${encodeURIComponent(JSON.stringify([value.role, value.name]))}`,
      value,
      provenance: { kind: 'observed', source },
    })),
  );
  expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-LOCATOR-AMBIGUOUS');
});

it('omits protected names and encoded paths before exposing discovery evidence', async () => {
  const { driver, visited } = pagesDriver((url) => ({
    elements: [
      { role: 'button', name: 'public' },
      { role: 'button', name: 'secret value' },
    ],
    links: new URL(url).pathname === '/' ? ['/secret%20value', '/public?token=secret%20value'] : [],
  }));
  const result = await resolveWebDiscovery(
    [
      observeWebAdapter(driver, {
        target: 'http://example.test/',
        containsProtected: (text) => decodeURIComponent(text).includes('secret value'),
        consent: () => true,
      }),
    ],
    context(),
  );
  expect(visited).toEqual([
    'http://example.test/',
    'http://example.test/public?token=secret%20value',
  ]);
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(
    result.evidence.some(
      (fact) => fact.kind === 'element' && JSON.stringify(fact.value).includes('public'),
    ),
  ).toBe(true);
  expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-PROTECTED-OMITTED');
});

it('prefers a unique semantic locator and filters protected test identifiers', async () => {
  const { driver } = pagesDriver(() => ({
    elements: [{ role: 'button', name: 'Save' }],
    testIds: [
      { id: 'save', role: 'button', name: 'Save' },
      { id: 'fallback', role: 'button', name: 'Duplicate' },
      { id: 'plain' },
      { id: 'secret value' },
    ],
    links: [],
  }));
  const result = await resolveWebDiscovery(
    [
      observeWebAdapter(driver, {
        target: 'http://example.test/',
        containsProtected: (text) => text.includes('secret value'),
        consent: () => true,
      }),
    ],
    context(),
  );
  expect(
    result.evidence.filter(({ kind }) => kind === 'element').map(({ value }) => value),
  ).toEqual([{ role: 'button', name: 'Save' }, { testId: 'fallback' }, { testId: 'plain' }]);
  expect(JSON.stringify(result)).not.toContain('secret value');
  expect(result.diagnostics.map(({ code }) => code)).toContain('WEB-PROTECTED-OMITTED');
});

describe('live discovery consent', () => {
  it('discloses risks and bounds before consent and never launches when denied', async () => {
    const memory = memoryDriver();
    let notice = '';
    const adapter = observeWebAdapter(memory.driver, {
      target: 'http://example.test/',
      consent: (value) => {
        notice = JSON.stringify(value);
        return false;
      },
    });
    const result = await resolveWebDiscovery([adapter], context());
    expect(notice).toContain('identity are not guaranteed in other states or later');
    expect(notice).toContain('raw replies');
    expect(notice).toContain('not a security sandbox');
    expect(notice).toContain('hard CPU or memory');
    expect(notice).toContain('30000');
    expect(memory.open()).toBe(0);
    expect(result.level).toBeUndefined();
    expect(result.diagnostics.map((item) => item.code)).toContain('WEB-CONSENT-DENIED');
  });
});

describe('live discovery lifecycle', () => {
  it('releases owned resources and reports observation as evidence', async () => {
    const memory = memoryDriver();
    const adapter = observeWebAdapter(memory.driver, {
      target: 'http://example.test/',
      consent: () => true,
    });
    const result = await resolveWebDiscovery([adapter], context());
    expect(result.evidence[0]?.provenance.kind).toBe('observed');
    expect(memory.open()).toBe(0);
    expect(memory.closedContexts()).toBe(1);
    expect(result.diagnostics.map((item) => item.code)).toContain('WEB-OBSERVATION-NOTICE');
  });

  it('releases the browser and context when page creation fails', async () => {
    const memory = memoryDriver({ newPageFails: true });
    const adapter = observeWebAdapter(memory.driver, {
      target: 'http://example.test/',
      consent: () => true,
    });
    await expect(resolveWebDiscovery([adapter], context())).rejects.toThrow();
    expect(memory.open()).toBe(0);
    expect(memory.closedContexts()).toBe(1);
  });

  it('rejects invalid limits and bypassing consent', async () => {
    const memory = memoryDriver();
    expect(() =>
      observeWebAdapter(memory.driver, {
        target: 'http://example.test/',
        limits: { pages: 0 },
        consent: () => true,
      }),
    ).toThrow();
    const adapter = observeWebAdapter(memory.driver, {
      target: 'http://example.test/',
      consent: () => true,
    });
    await expect(adapter.discover(context())).rejects.toThrow();
    expect(memory.open()).toBe(0);
  });
  it('times out a pending navigation and releases both browser and context', async () => {
    const memory = memoryDriver();
    const driver = {
      ...memory.driver,
      launch: async (...args: Parameters<typeof memory.driver.launch>) => {
        const browser = await memory.driver.launch(...args);
        return {
          ...browser,
          newContext: async () => {
            const opened = await browser.newContext();
            return {
              ...opened,
              newPage: async () => {
                const page = await opened.newPage();
                return {
                  ...page,
                  goto: (_url: string, options?: { readonly signal?: AbortSignal }) => {
                    const signal = options?.signal;
                    return new Promise<void>((_resolve, reject) => {
                      if (signal?.aborted) reject(signal.reason);
                      else
                        signal?.addEventListener('abort', () => reject(signal.reason), {
                          once: true,
                        });
                    });
                  },
                };
              },
            };
          },
        };
      },
    };
    const adapter = observeWebAdapter(driver, {
      target: 'http://example.test/',
      limits: { timeMs: 100 },
      consent: () => true,
    });
    const result = await resolveWebDiscovery([adapter], context());
    expect(result.diagnostics.map((item) => item.code)).toContain('WEB-TIME-LIMIT');
    expect(memory.open()).toBe(0);
    expect(memory.closedContexts()).toBe(1);
  });
});
