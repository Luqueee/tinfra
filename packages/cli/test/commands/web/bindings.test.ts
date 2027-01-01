import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';

import { web } from 'tinfra/protocols';
import type { WebDriver } from 'tinfra/adapters';
import { checkProjects, generateProjects, testProjects } from 'tinfra/project';
import { manifest, write } from '@tinfra/kit';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

// These tests generate and check artifacts; a loaded CI runner needs more than the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const close = async () => {};
function nextProject(cwd: string, version = '15.5.9') {
  mkdirSync(join(cwd, 'app'), { recursive: true });
  mkdirSync(join(cwd, 'node_modules', 'next'), { recursive: true });
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ type: 'module', dependencies: { next: version } }),
  );
  writeFileSync(
    join(cwd, 'node_modules', 'next', 'package.json'),
    JSON.stringify({ name: 'next', version }),
  );
  writeFileSync(join(cwd, 'app', 'page.tsx'), 'export default function Page() { return null }');
}

it('uses a Kit-prepared binding to generate the model loaded by its web client', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-kit-web-flow-'));
  try {
    nextProject(cwd);
    mkdirSync(join(cwd, 'node_modules', '@tinfra'));
    symlinkSync(resolve('packages/tinfra'), join(cwd, 'node_modules', 'tinfra'), 'dir');
    symlinkSync(resolve('packages/web'), join(cwd, 'node_modules', '@tinfra', 'web'), 'dir');
    await write(
      manifest.plan().service('kit-fixture', {
        cwd: '.',
        command: ['node', 'server.js'],
        listen: { port: 43991 },
        ready: { type: 'http', path: '/' },
        webClient: { driver: 'playwright' },
      }),
      join(cwd, 'tinfra.config.ts'),
    );
    expect(await generateProjects({ cwd })).toMatchObject([
      { project: 'kit-fixture' },
      { project: 'project view' },
    ]);
    expect(existsSync(join(cwd, '.tinfra', 'web-discovery'))).toBe(false);
    const bodyCapabilities = { request: false, response: false };
    const driver: WebDriver = {
      name: 'fixture',
      bodyCapabilities,
      async launch() {
        return {
          bodyCapabilities,
          close,
          [Symbol.asyncDispose]: close,
          async newContext() {
            throw new Error('Unexpected page');
          },
        };
      },
    };
    const client = await web.bind(driver)(
      { url: 'http://localhost:43991' },
      {
        binding: 'kit-fixture',
        signal: new AbortController().signal,
        outputRoot: '.tinfra',
        outputProject: cwd,
      },
    );
    await client[Symbol.asyncDispose]();
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('does not turn incidental unsupported or unverified web detection into an HTTP generation failure', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-incidental-web-'));
  try {
    nextProject(cwd, '12.0.0');
    const entry = resolve('packages/tinfra/src/index.ts');
    const source = 'root0/api.ts';
    const schema = `${source}#/string`;
    const contract = {
      version: 1,
      protocol: 'http',
      sources: [{ id: source, sha256: 'a'.repeat(64) }],
      schemas: [{ id: schema, source, pointer: '/string', schema: { type: 'string' } }],
      operations: [
        {
          id: 'get',
          method: 'GET',
          path: '/users',
          parameters: [],
          responses: [{ status: 200, schema }],
          source,
          pointer: '/get',
        },
      ],
    };
    writeFileSync(
      join(cwd, 'tinfra.config.ts'),
      `
      import { tinfra } from ${JSON.stringify(entry)}; import { external } from ${JSON.stringify(resources)};
      const adapters = [{ kind: 'custom', version: '1', fingerprint: async () => undefined,
        discover: async () => ({ contract: ${JSON.stringify(contract)} }) }];
      export default Object.assign(tinfra.bind('api', external({ url: 'http://example.test' }),
        { source: { kind: 'custom' } }), { adapters });`,
    );
    expect(await generateProjects({ cwd })).toMatchObject([
      { project: 'api' },
      { project: 'project view' },
    ]);
    await expect(generateProjects({ cwd, type: 'web' })).rejects.toThrow('UNSUPPORTED_VERSION');
    rmSync(join(cwd, 'node_modules', 'next'), { recursive: true });
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'api', stale: [] },
      { project: 'project view', stale: [] },
    ]);
    await expect(generateProjects({ cwd, type: 'web' })).rejects.toThrow('UNVERIFIED_VERSION');
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});

it('plans separate web roots together and checks shared-root bindings independently', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'tinfra-multiple-web-'));
  try {
    const first = join(cwd, 'first');
    const second = join(cwd, 'second');
    nextProject(first);
    nextProject(second);
    writeFileSync(join(cwd, 'package.json'), '{"type":"module"}');
    const entry = resolve('packages/tinfra/src/index.ts');
    const config = (
      other: string,
    ) => `import { tinfra } from ${JSON.stringify(entry)}; import { service, external } from ${JSON.stringify(resources)};
      const site = (cwd, port) => service({ cwd, command: ['node', '-e', 'process.exit(1)'], listen: { port }, ready: { type: 'http', path: '/' } });
      export default tinfra.bind('first', site(${JSON.stringify(first)}, 43991), { source: { kind: 'web', driver: 'playwright' } })
        .bind('second', site(${JSON.stringify(other)}, 43992), { source: { kind: 'web', driver: 'playwright' } })
        .bind('noop', external({ url: 'http://127.0.0.1:1' }));`;
    writeFileSync(join(cwd, 'tinfra.config.ts'), config(second));
    expect(await generateProjects({ cwd })).toMatchObject([
      { project: 'first' },
      { project: 'second' },
      { project: 'project view' },
    ]);
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'first', stale: [] },
      { project: 'project view', stale: [] },
      { project: 'second', stale: [] },
    ]);
    writeFileSync(join(cwd, 'tinfra.config.ts'), config(first));
    await expect(generateProjects({ cwd })).rejects.toThrow('Ambiguous automatic web bindings');
    await generateProjects({ cwd, project: 'second' });
    expect(await checkProjects({ cwd })).toEqual([
      { project: 'first', stale: [] },
      { project: 'project view', stale: [] },
      { project: 'second', stale: [] },
    ]);
    writeFileSync(
      join(cwd, 'probe.test.mjs'),
      `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(join(cwd, 'ran'))}, 'yes');`,
    );
    await testProjects({ cwd, only: ['noop'], runner: 'node:test', files: ['probe.test.mjs'] });
    expect(existsSync(join(cwd, 'ran'))).toBe(true);
    await expect(testProjects({ cwd, only: ['noop'], generate: true })).rejects.toThrow(
      'Ambiguous automatic web bindings',
    );
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
