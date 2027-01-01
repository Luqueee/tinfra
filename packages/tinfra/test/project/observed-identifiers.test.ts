import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { generateWebModel } from 'tinfra/codegen';
import type { WebEvidence } from '../../src/sources/core/adapter';
import { observedPages } from '../../src/project/observation/observed-model';

const source = 'http://example.test/';
const page = `${source}#page-0`;
const provenance = { kind: 'observed', source } as const;
function evidence(locators: { role: string; name: string }[]): WebEvidence[] {
  return [
    { kind: 'page', subject: page, value: true, provenance },
    ...locators.map((value, index) => ({
      kind: 'element' as const,
      subject: `${page}-element-${index}`,
      value,
      provenance,
    })),
  ];
}

it('shortens long names and deterministically disambiguates truncation without changing locators', () => {
  const locators = [
    { role: 'link', name: 'Notifications let your community know when a streamer goes live' },
    { role: 'link', name: 'Notifications let your community receive new videos' },
    { role: 'button', name: 'Save changes' },
    { role: 'link', name: 'Browse all available public posts today' },
  ];
  const facts = evidence(locators);
  const first = observedPages(facts);
  expect(first).toEqual(observedPages(facts.toReversed()));
  const elements = first.pages[0]?.elements ?? [];
  expect(elements).toHaveLength(4);
  expect(
    elements.map(({ locator }) => (locator.by === 'role' ? locator.name : '')).toSorted(),
  ).toEqual(locators.map(({ name }) => name).toSorted());
  expect(
    elements.find(({ locator }) => locator.by === 'role' && locator.name === 'Save changes')?.id,
  ).toBe('element-button-save-changes');
  expect(
    elements.find(({ locator }) => locator.by === 'role' && locator.name.startsWith('Browse'))?.id,
  ).toBe('element-link-browse-all-available-public');
  const collisions = elements.filter(
    ({ locator }) => locator.by === 'role' && locator.name.startsWith('Notifications'),
  );
  expect(new Set(collisions.map(({ id }) => id)).size).toBe(2);
  for (const element of collisions) {
    expect(element.id).toMatch(/^element-link-notifications-let-your-community-[0-9a-f]{12}$/);
    expect(element.locator).toEqual({
      by: 'role',
      role: 'link',
      name: element.locator.by === 'role' ? element.locator.name : '',
      exact: true,
    });
  }
  expect(first.diagnostics).toEqual([]);
});

it('omits a final identifier collision rather than mapping a locator incorrectly', () => {
  const first = { role: 'button', name: 'One two three four alpha' };
  const second = { role: 'button', name: 'One two three four beta' };
  const hash = createHash('sha256')
    .update(JSON.stringify({ by: 'role', ...first, exact: true }))
    .digest('hex')
    .slice(0, 12);
  const result = observedPages(
    evidence([first, second, { role: 'button one two three four', name: hash }]),
  );
  expect(
    result.pages[0]?.elements.map(({ locator }) => (locator.by === 'role' ? locator.name : '')),
  ).toEqual([second.name]);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'WEB-LOCATOR-ID-COLLISION' }),
  );
});

it('still omits locators whose full identifiers normalize identically', () => {
  const result = observedPages(
    evidence([
      { role: 'button', name: 'A B' },
      { role: 'button', name: 'A-B' },
    ]),
  );
  expect(result.pages[0]?.elements).toEqual([]);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'WEB-LOCATOR-ID-COLLISION' }),
  );
});

it('associates encoded element identities with the correct observed page', () => {
  const sources = ['http://example.test/first-element-page', 'http://example.test/second'] as const;
  const values = [
    { role: 'button', name: 'first-element-action' },
    { role: 'link', name: 'second-element-action' },
  ];
  const facts: WebEvidence[] = values.flatMap((value, index) => {
    const pageSource = index === 0 ? sources[0] : sources[1];
    const subject = `${pageSource}#page-${index}`;
    const observed = { kind: 'observed' as const, source: pageSource };
    return [
      { kind: 'page' as const, subject, value: true, provenance: observed },
      {
        kind: 'element' as const,
        subject: `${subject}-element-${encodeURIComponent(JSON.stringify([value.role, value.name]))}`,
        value,
        provenance: observed,
      },
    ];
  });
  const result = observedPages(facts);
  expect(
    result.pages.map(({ path, elements }) => ({
      path,
      elements: elements.map((element) => ({
        locator: element.locator,
        provenance: element.provenance,
      })),
    })),
  ).toEqual([
    {
      path: '/first-element-page',
      elements: [
        {
          locator: { by: 'role', ...values[0], exact: true },
          provenance: { kind: 'observed', source: sources[0] },
        },
      ],
    },
    {
      path: '/second',
      elements: [
        {
          locator: { by: 'role', ...values[1], exact: true },
          provenance: { kind: 'observed', source: sources[1] },
        },
      ],
    },
  ]);
  expect(result.diagnostics).toEqual([]);
});

it('omits genuinely different paths that collide on a page identifier', () => {
  const facts: WebEvidence[] = ['/a-b', '/a/b'].map((path, index) => {
    const pageSource = `http://example.test${path}`;
    return {
      kind: 'page',
      subject: `${pageSource}#page-${index}`,
      value: true,
      provenance: { kind: 'observed', source: pageSource },
    };
  });
  const result = observedPages(facts);
  expect(result.pages).toEqual([]);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'WEB-PAGE-ID-COLLISION' }),
  );
});

it('preserves exact observed test identifiers independently of ordering and dynamic text', () => {
  const escaped = 'widget["quoted"]\\value';
  const facts: WebEvidence[] = [
    { kind: 'page', subject: page, value: true, provenance },
    {
      kind: 'element',
      subject: `${page}-element-a`,
      value: { testId: escaped, text: 'changes' },
      provenance,
    },
    { kind: 'element', subject: `${page}-element-b`, value: { testId: 'other' }, provenance },
    {
      kind: 'element',
      subject: `${page}-element-c`,
      value: { role: 'button', name: 'Save', testId: 'save' },
      provenance,
    },
  ];
  const result = observedPages(facts);
  expect(JSON.stringify(result)).toBe(JSON.stringify(observedPages(facts.toReversed())));
  expect(result.pages[0]?.elements).toContainEqual({
    id: `element-testid-widget-quoted-value-${createHash('sha256').update(escaped).digest('hex').slice(0, 12)}`,
    provenance,
    locator: { by: 'testId', id: escaped },
  });
  expect(result.pages[0]?.elements).toContainEqual({
    id: 'element-button-save',
    provenance,
    locator: { by: 'role', role: 'button', name: 'Save', exact: true },
  });
  expect(JSON.stringify(result)).not.toContain('changes');
  expect(result.diagnostics).toEqual([]);
});

it('does not reassign an old identifier when an observed test identifier changes or disappears', () => {
  const fact = (id: string): WebEvidence => ({
    kind: 'element',
    subject: `${page}-element-value`,
    value: { testId: id },
    provenance,
  });
  const pageFact: WebEvidence = { kind: 'page', subject: page, value: true, provenance };
  const before = observedPages([pageFact, fact('A B')]).pages[0]?.elements[0]?.id;
  const after = observedPages([pageFact, fact('A-B')]).pages[0]?.elements[0]?.id;
  expect(before).toBeDefined();
  expect(after).not.toBe(before);
  expect(observedPages([pageFact]).pages[0]?.elements).toEqual([]);
});

it('diagnoses duplicate observed test identifier facts rather than exposing either', () => {
  const fact: WebEvidence = {
    kind: 'element',
    subject: `${page}-element-id`,
    value: { testId: 'duplicate' },
    provenance,
  };
  const result = observedPages([
    { kind: 'page', subject: page, value: true, provenance },
    fact,
    fact,
  ]);
  expect(result.pages[0]?.elements).toEqual([]);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'WEB-LOCATOR-ID-COLLISION' }),
  );
});

it('diagnoses a shortened semantic identifier colliding with a test identifier', () => {
  const hash = createHash('sha256').update('a-b-c-d').digest('hex').slice(0, 12);
  const facts: WebEvidence[] = [
    { kind: 'page', subject: page, value: true, provenance },
    { kind: 'element', subject: `${page}-element-a`, value: { testId: 'a-b-c-d' }, provenance },
    {
      kind: 'element',
      subject: `${page}-element-b`,
      value: { role: 'testid-a', name: `b c d ${hash} extra` },
      provenance,
    },
  ];
  const result = observedPages(facts);
  expect(result.pages[0]?.elements).toEqual([]);
  expect(result.diagnostics).toContainEqual(
    expect.objectContaining({ code: 'WEB-LOCATOR-ID-COLLISION' }),
  );
});

const generate = (facts: WebEvidence[]) =>
  generateWebModel({
    id: 'web.json',
    bytes: new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        protocol: 'web',
        pages: observedPages(facts).pages,
      }),
    ),
  });

it('generates typed model artifacts from observed identifiers and removes stale bindings', () => {
  const fact: WebEvidence = {
    kind: 'element',
    subject: `${page}-element-id`,
    value: { testId: 'live-panel' },
    provenance,
  };
  const pageFact: WebEvidence = { kind: 'page', subject: page, value: true, provenance };
  const result = generate([pageFact, fact]);
  const id = `element-testid-live-panel-${createHash('sha256').update('live-panel').digest('hex').slice(0, 12)}`;
  expect(result.files).toEqual(generate([fact, pageFact]).files);
  expect(result.files['web.ts']).toContain(id);
  expect(result.files['web.ts']).toContain('"by": "testId"');
  expect(result.files['web.ts']).toContain('"kind": "observed"');
  expect(generate([pageFact]).files['web.ts']).not.toContain(id);
});

it('keeps the observed fact that a control is a text input', () => {
  const pageFact: WebEvidence = { kind: 'page', subject: page, value: true, provenance };
  const element = (value: WebEvidence['value']): WebEvidence => ({
    kind: 'element',
    subject: `${page}-element-id`,
    value,
    provenance,
  });
  const text = (value: WebEvidence['value']) =>
    generate([pageFact, element(value)]).files['web.ts'];
  expect(text({ testId: 'name', control: 'textInput' })).toContain('"control": "textInput"');
  expect(text({ role: 'textbox', name: 'Name', control: 'textInput' })).toContain('"textInput"');
  expect(text({ testId: 'name' })).not.toContain('textInput');
});

it('typechecks observed test identifier consumers and rejects removed or changed identifiers', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-observed-types-'));
  try {
    const pageFact: WebEvidence = { kind: 'page', subject: page, value: true, provenance };
    const fact = (id: string): WebEvidence => ({
      kind: 'element',
      subject: `${page}-element-id`,
      value: { testId: id },
      provenance,
    });
    const original = generate([pageFact, fact('live-panel')]);
    const id = observedPages([pageFact, fact('live-panel')]).pages[0]?.elements[0]?.id;
    if (id === undefined) throw new Error('Observed test identifier was not generated');
    writeFileSync(join(cwd, 'web.ts'), original.files['web.ts'] ?? '');
    writeFileSync(
      join(cwd, 'consumer.ts'),
      [
        "import type { WebClient } from 'tinfra';",
        "import type { web } from './web.js';",
        'declare const client: WebClient<unknown, typeof web>;',
        "const page = await client.open('page-root');",
        `await page.ui[${JSON.stringify(id)}].text();`,
      ].join('\n'),
    );
    writeFileSync(
      join(cwd, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          noEmit: true,
          skipLibCheck: true,
          strict: true,
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          lib: ['ESNext', 'DOM'],
          types: ['node'],
          typeRoots: [resolve('node_modules/@types')],
          paths: {
            tinfra: [resolve('packages/tinfra/src/protocols/clients/web/index.ts')],
            'tinfra/*': [resolve('packages/tinfra/src/protocols/clients/web/index.ts')],
          },
        },
        files: ['consumer.ts'],
      }),
    );
    const typecheck = () =>
      spawnSync(resolve('node_modules/.bin/tsc'), ['-p', 'tsconfig.json'], {
        cwd,
        encoding: 'utf8',
      });
    const before = typecheck();
    expect(before.status, before.stdout + before.stderr).toBe(0);
    for (const facts of [
      [pageFact, fact('other')],
      [pageFact, fact('live-panel-changed')],
    ]) {
      writeFileSync(join(cwd, 'web.ts'), generate(facts).files['web.ts'] ?? '');
      const after = typecheck();
      expect(after.status).not.toBe(0);
      expect(after.stdout).toContain('error TS7053');
      expect(after.stdout).toContain(id);
    }
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}, 30_000);
