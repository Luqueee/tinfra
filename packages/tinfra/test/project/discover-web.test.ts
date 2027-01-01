import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import type { WebEvidence } from '../../src/sources/core/adapter';
import { generateWebModel } from 'tinfra/codegen';
import type { WebDiscoveryAdapter } from 'tinfra/adapters';
import { checkProjects, generateProjects, testProjects } from 'tinfra/project';
import { checkSources } from '../../src/project/generation/generate';
import { context } from '../../src/project/generation/adapters';
import { discoverWeb, resolveWebModel } from '../../src/project/observation';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

function observation(evidence: readonly WebEvidence[]): WebDiscoveryAdapter {
  return {
    id: 'test-observation',
    level: 'N0',
    detect: async () => ({ matched: true, diagnostics: [] }),
    discover: async () => ({ evidence, diagnostics: [] }),
  };
}

it('derives deterministic observed page and locator identifiers independent of evidence order', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-observed-identifiers-'));
  try {
    const source = 'http://example.test/orders';
    const page = `${source}#page-0`;
    const evidence: WebEvidence[] = [
      {
        kind: 'page',
        subject: page,
        value: true,
        provenance: { kind: 'observed', source },
      },
      {
        kind: 'element',
        subject: `${page}-element-button`,
        value: { role: 'button', name: 'Save' },
        provenance: { kind: 'observed', source },
      },
      {
        kind: 'element',
        subject: `${page}-element-link`,
        value: { role: 'link', name: 'Help' },
        provenance: { kind: 'observed', source },
      },
    ];
    const first = await resolveWebModel(cwd, new AbortController().signal, observation(evidence));
    const reversed = await resolveWebModel(
      cwd,
      new AbortController().signal,
      observation(evidence.toReversed()),
    );
    expect(first.contract.pages).toEqual(reversed.contract.pages);
    expect(first.contract.pages).toEqual([
      {
        id: 'page-orders',
        path: '/orders',
        provenance: { kind: 'observed', source },
        elements: [
          {
            id: 'element-button-save',
            provenance: { kind: 'observed', source },
            locator: { by: 'role', role: 'button', name: 'Save', exact: true },
          },
          {
            id: 'element-link-help',
            provenance: { kind: 'observed', source },
            locator: { by: 'role', role: 'link', name: 'Help', exact: true },
          },
        ],
      },
    ]);
    expect(first.result.diagnostics.map(({ code }) => code)).toContain('WEB-LOCATOR-STATE-BOUND');
    const generated = generateWebModel({
      id: 'observed.json',
      bytes: new TextEncoder().encode(JSON.stringify(first.contract)),
    });
    expect(generated.files['web.ts']).toContain('"element-button-save"');
    expect(generated.files['web.ts']).toContain('"kind": "observed"');
    expect(generated.files['web.ts']).toContain('"exact": true');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('reports normalized identifier collisions and omits the affected locators', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-observed-collision-'));
  try {
    const source = 'http://example.test/orders';
    const page = `${source}#page-0`;
    const result = await resolveWebModel(
      cwd,
      new AbortController().signal,
      observation([
        {
          kind: 'page',
          subject: page,
          value: true,
          provenance: { kind: 'observed', source },
        },
        {
          kind: 'element',
          subject: `${page}-element-one`,
          value: { role: 'button', name: 'A B' },
          provenance: { kind: 'observed', source },
        },
        {
          kind: 'element',
          subject: `${page}-element-two`,
          value: { role: 'button', name: 'A-B' },
          provenance: { kind: 'observed', source },
        },
      ]),
    );
    expect(result.contract.pages[0]?.elements).toEqual([]);
    expect(result.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'WEB-LOCATOR-ID-COLLISION' }),
    );
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('omits colliding observed page IDs and locators without stable names', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-observed-ambiguous-'));
  try {
    const source = 'http://example.test/orders';
    const pages = await resolveWebModel(
      cwd,
      new AbortController().signal,
      observation([
        {
          kind: 'page',
          subject: `${source}#page-0`,
          value: true,
          provenance: { kind: 'observed', source },
        },
        {
          kind: 'page',
          subject: `${source}#page-1`,
          value: true,
          provenance: { kind: 'observed', source },
        },
      ]),
    );
    expect(pages.contract.pages).toEqual([]);
    expect(pages.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'WEB-PAGE-ID-COLLISION' }),
    );

    const page = `${source}#page-2`;
    const unnamed = await resolveWebModel(
      cwd,
      new AbortController().signal,
      observation([
        {
          kind: 'page',
          subject: page,
          value: true,
          provenance: { kind: 'observed', source },
        },
        {
          kind: 'element',
          subject: `${page}-element-button`,
          value: { role: 'button', name: '' },
          provenance: { kind: 'observed', source },
        },
      ]),
    );
    expect(unnamed.contract.pages[0]?.elements).toEqual([]);
    expect(unnamed.result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'WEB-LOCATOR-UNSUPPORTED' }),
    );
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('omits a locator when its generated identifier contains a protected value', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-protected-id-'));
  try {
    const source = 'http://example.test/';
    const page = `${source}#page-0`;
    const result = await resolveWebModel(
      cwd,
      new AbortController().signal,
      observation([
        { kind: 'page', subject: page, value: true, provenance: { kind: 'observed', source } },
        {
          kind: 'element',
          subject: `${page}-element-one`,
          value: { role: 'button', name: 'Secret Value' },
          provenance: { kind: 'observed', source },
        },
      ]),
      (text) => text.includes('secret-value'),
    );
    expect(result.contract.pages[0]?.elements).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('secret-value');
    expect(result.result.diagnostics.map(({ code }) => code)).toContain('WEB-PROTECTED-OMITTED');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('omits static routes containing configured protected values before generating evidence', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-protected-routes-'));
  try {
    mkdirSync(join(cwd, 'app', 'protected-route'), { recursive: true });
    mkdirSync(join(cwd, 'app', 'public'), { recursive: true });
    mkdirSync(join(cwd, 'node_modules', 'next'), { recursive: true });
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ dependencies: { next: '15.5.9' } }));
    writeFileSync(
      join(cwd, 'node_modules', 'next', 'package.json'),
      JSON.stringify({ name: 'next', version: '15.5.9' }),
    );
    writeFileSync(
      join(cwd, 'app', 'protected-route', 'page.tsx'),
      'export default function Page() { return null }',
    );
    writeFileSync(
      join(cwd, 'app', 'public', 'page.tsx'),
      'export default function Page() { return null }',
    );
    const result = await resolveWebModel(cwd, new AbortController().signal, undefined, (text) =>
      text.includes('protected-route'),
    );
    expect(JSON.stringify(result)).not.toContain('protected-route');
    expect(result.contract.routeEvidence?.some((fact) => fact.subject === '/public')).toBe(true);
    expect(result.result.diagnostics.map(({ code }) => code)).toContain('WEB-PROTECTED-OMITTED');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('generates reviewable N1 evidence without promoting routes', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-discover-web-'));
  try {
    mkdirSync(join(cwd, 'app', 'users', '[id]'), { recursive: true });
    mkdirSync(join(cwd, 'node_modules', 'next'), { recursive: true });
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ type: 'module', dependencies: { next: '15.5.9' } }),
    );
    writeFileSync(
      join(cwd, 'node_modules', 'next', 'package.json'),
      JSON.stringify({ name: 'next', version: '15.5.9' }),
    );
    const source = join(cwd, 'app', 'users', '[id]', 'page.tsx');
    writeFileSync(source, 'export default function Page() { return null }');
    const result = await discoverWeb(cwd, new AbortController().signal);
    expect(result.level).toBe('N1');
    expect(result.routeEvidence).toEqual([
      {
        subject: '/users/:id',
        route: { pattern: '/users/:id', parameters: ['id'] },
        file: 'app/users/[id]/page.tsx',
        provenance: { kind: 'static', source: 'app/users/[id]/page.tsx' },
      },
    ]);
    const input = { version: 1, protocol: 'web', pages: [], routeEvidence: result.routeEvidence };
    const generated = generateWebModel({
      id: 'web.json',
      bytes: new TextEncoder().encode(JSON.stringify(input)),
    });
    const text = generated.files['web.ts'] ?? '';
    expect(text.split('export const facts')[0]).toContain('export const web = {}');
    expect(text).toContain('UNASSOCIATED_EVIDENCE');
    expect(readFileSync(source, 'utf8')).toBe('export default function Page() { return null }');
    const entry = resolve('packages/tinfra/src/index.ts');
    writeFileSync(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; export default Object.assign(tinfra, { output: 'generated' });`,
    );
    writeFileSync(
      join(cwd, 'probe.test.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(cwd, 'ran'))}, 'yes');`,
    );
    await expect(
      testProjects({ cwd, runner: 'node:test', files: ['probe.test.mjs'] }),
    ).rejects.toThrow('Generated files are missing or out of date');
    expect(existsSync(join(cwd, 'ran'))).toBe(false);
    expect(await checkSources(await context({ cwd }), {}, false)).toEqual([]);
    expect(await generateProjects({ cwd })).toMatchObject([{ project: 'web-discovery' }]);
    expect(readFileSync(join(cwd, 'generated/web-discovery/web.json'), 'utf8')).toBe(
      generated.files['web.json'],
    );
    expect(readFileSync(join(cwd, 'generated/web-discovery/web.ts'), 'utf8')).toBe(
      generated.files['web.ts'],
    );
    expect(
      JSON.parse(readFileSync(join(cwd, 'generated/web-discovery/discovery.json'), 'utf8'))
        .candidates,
    ).toEqual(['next-app-router']);
    expect(await checkProjects({ cwd })).toEqual([{ project: 'web-discovery', stale: [] }]);
    await testProjects({ cwd, runner: 'node:test', files: ['probe.test.mjs'] });
    expect(existsSync(join(cwd, 'ran'))).toBe(true);
    rmSync(join(cwd, 'ran'));
    writeFileSync(source, 'export default function Page() { return <div>changed</div> }');
    mkdirSync(join(cwd, 'app', 'new'));
    writeFileSync(join(cwd, 'app', 'new', 'page.tsx'), 'export default function Page() {}');
    await expect(
      testProjects({ cwd, runner: 'node:test', files: ['probe.test.mjs'] }),
    ).rejects.toThrow('Generated files are missing or out of date');
    expect(existsSync(join(cwd, 'ran'))).toBe(false);
    rmSync(join(cwd, 'app', 'new'), { recursive: true });
    expect(await generateProjects({ cwd, output: 'override' })).toMatchObject([
      { project: 'web-discovery' },
    ]);
    expect(await checkProjects({ cwd, output: 'override' })).toEqual([
      { project: 'web-discovery', stale: [] },
    ]);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}, 30_000);

it('generates and checks a pathless web binding from static evidence without starting its service', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-discover-web-binding-'));
  try {
    mkdirSync(join(cwd, 'app'), { recursive: true });
    mkdirSync(join(cwd, 'node_modules', 'next'), { recursive: true });
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ type: 'module', dependencies: { next: '15.5.9' } }),
    );
    writeFileSync(
      join(cwd, 'node_modules', 'next', 'package.json'),
      JSON.stringify({ name: 'next', version: '15.5.9' }),
    );
    writeFileSync(join(cwd, 'app', 'page.tsx'), 'export default function Page() { return null }');
    const entry = resolve('packages/tinfra/src/index.ts');
    writeFileSync(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { service } from ${JSON.stringify(resources)}; export default tinfra.bind('site', service({ command: ['node', '-e', 'process.exit(1)'], cwd: ${JSON.stringify(cwd)}, listen: { port: 43991 }, ready: { type: 'http', path: '/' } }), { source: { kind: 'web', driver: 'playwright' } });`,
    );

    expect(await generateProjects({ cwd })).toMatchObject([
      { project: 'site' },
      { project: 'project view' },
    ]);
    const generated = readFileSync(join(cwd, '.tinfra', 'site', 'web.ts'), 'utf8');
    expect(generated).toContain('export const routeEvidence = [');
    expect(generated).toContain('"subject": "/"');
    expect(generated).toContain('"file": "app/page.tsx"');
    expect(readFileSync(join(cwd, '.tinfra', 'site', 'discovery.json'), 'utf8')).toContain(
      '"observed": false',
    );
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'project view', stale: [] },
      { project: 'site', stale: [] },
    ]);
    mkdirSync(join(cwd, 'app', 'about'));
    writeFileSync(
      join(cwd, 'app', 'about', 'page.tsx'),
      'export default function Page() { return null }',
    );
    expect((await checkProjects({ cwd })).at(-1)?.stale).toContain('.tinfra/site/web.ts');
    expect(existsSync(join(cwd, 'web-contract.json'))).toBe(false);
    await expect(testProjects({ cwd, generate: true })).rejects.toThrow('not authorized');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}, 30_000);

it('generates React Router static route evidence without starting its configured service', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-discover-react-router-'));
  try {
    mkdirSync(join(cwd, 'app'), { recursive: true });
    mkdirSync(join(cwd, 'node_modules', 'react-router'), { recursive: true });
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ type: 'module', dependencies: { 'react-router': '7.14.2' } }),
    );
    writeFileSync(
      join(cwd, 'node_modules', 'react-router', 'package.json'),
      JSON.stringify({ name: 'react-router', version: '7.14.2' }),
    );
    writeFileSync(
      join(cwd, 'app', 'routes.ts'),
      `import { type RouteConfig, index, route } from '@react-router/dev/routes'; export default [index('home.tsx'), route('users', 'users.tsx')] satisfies RouteConfig;`,
    );
    const entry = resolve('packages/tinfra/src/index.ts');
    writeFileSync(
      join(cwd, 'tinfra.config.ts'),
      `import { tinfra } from ${JSON.stringify(entry)}; import { service } from ${JSON.stringify(resources)}; export default tinfra.bind('site', service({ command: ['node', '-e', 'process.exit(1)'], cwd: ${JSON.stringify(cwd)}, listen: { port: 43992 }, ready: { type: 'http', path: '/' } }), { source: { kind: 'web', driver: 'playwright' } });`,
    );

    expect(await generateProjects({ cwd, type: 'web' })).toMatchObject([
      { project: 'site' },
      { project: 'project view' },
    ]);
    const generated = readFileSync(join(cwd, '.tinfra', 'site', 'web.ts'), 'utf8');
    expect(generated).toContain('"subject": "/users"');
    expect(generated).toContain('"file": "app/users.tsx"');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}, 30_000);
