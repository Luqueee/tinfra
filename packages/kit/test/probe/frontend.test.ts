import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { StartPlan } from 'tinfra/codegen';
import { sourceAdapters } from 'tinfra/adapters';
import { inspect, manifest, validate, write } from 'tinfra/project';
import { describe, expect, it } from 'vitest';
import { compareStartPlan, probe, serviceFromStartPlan } from '../../src/probe';
import { project } from './project';

describe('frontend evidence', () => {
  it('does not execute scripts while inspecting', async () => {
    const dir = await project({
      'package.json': JSON.stringify({ scripts: { dev: 'touch executed' } }),
    });
    await inspect(dir);
    expect(existsSync(join(dir, 'executed'))).toBe(false);
  });

  it('reports manager conflicts and independent script ports without exposing commands', async () => {
    const facts = await inspect(
      await project({
        'package.json': JSON.stringify({
          packageManager: 'pnpm@9.0.0',
          scripts: {
            dev: 'vite --port 5173',
            start: 'node server.js --port $PORT',
            'dev:secret': 'TOKEN=private-value vite',
          },
        }),
        'package-lock.json': '{}',
        'pnpm-lock.yaml': '',
        'yarn.lock': '',
        'bun.lock': '',
      }),
    );
    expect(facts.frontend.managers).toEqual([
      { name: 'pnpm', source: 'package.json' },
      { name: 'npm', source: 'package-lock.json' },
      { name: 'pnpm', source: 'pnpm-lock.yaml' },
      { name: 'bun', source: 'bun.lock' },
      { name: 'yarn', source: 'yarn.lock' },
    ]);
    expect(facts.frontend.scripts).toEqual([
      { name: 'dev', source: 'package.json#scripts.dev', fixedPort: 5173 },
      { name: 'start', source: 'package.json#scripts.start' },
      { name: 'dev:secret', source: 'package.json#scripts.dev:secret' },
    ]);
    expect(facts.frontend.diagnostics.map((item) => item.code)).toEqual([
      'FRONTEND_MANAGER_CONFLICT',
      'FRONTEND_SCRIPT_PORT_UNKNOWN',
    ]);
    expect(facts.frontend.diagnostics[1]?.source).toBe('package.json#scripts.start');
    expect(JSON.stringify(facts)).not.toContain('private-value');
  });

  it('reports absent or unsupported manager evidence without selecting a manager', async () => {
    const absent = await inspect(await project({ 'package.json': '{}' }));
    expect(absent.frontend.managers).toEqual([]);
    expect(absent.frontend.diagnostics[0]?.code).toBe('FRONTEND_MANAGER_UNKNOWN');
    const invalid = await inspect(
      await project({ 'package.json': '{"packageManager":"other@1"}', 'bun.lockb': '' }),
    );
    expect(invalid.frontend.managers).toEqual([{ name: 'bun', source: 'bun.lockb' }]);
    expect(invalid.frontend.diagnostics[0]?.code).toBe('FRONTEND_MANAGER_UNKNOWN');
  });

  it('does not claim ambiguous, invalid, or unrelated port arguments as fixed', async () => {
    const facts = await inspect(
      await project({
        'package.json': JSON.stringify({
          scripts: {
            dev: 'vite --port 70000',
            start: 'vite --port 3000 && other',
            serve: 'echo --port 1234',
            server: 'vite --port',
            'dev:vite': 'PORT=3000 vite',
            'dev:router': 'PORT=3000 react-router dev',
          },
        }),
        'npm-shrinkwrap.json': '{}',
      }),
    );
    expect(facts.frontend.scripts.every((script) => script.fixedPort === undefined)).toBe(true);
    expect(
      facts.frontend.diagnostics.filter((item) => item.code === 'FRONTEND_SCRIPT_PORT_UNKNOWN'),
    ).toHaveLength(6);
    expect(facts.frontend.managers).toEqual([{ name: 'npm', source: 'npm-shrinkwrap.json' }]);
  });

  it('recognizes Next.js PORT assignments without treating them as Vite settings', async () => {
    const facts = await inspect(
      await project({
        'package.json': JSON.stringify({ scripts: { dev: 'PORT=3000 next dev' } }),
        'package-lock.json': '{}',
      }),
    );
    expect(facts.frontend.scripts).toEqual([
      { name: 'dev', source: 'package.json#scripts.dev', fixedPort: 3000 },
    ]);
  });
});
it('detects an installed supported frontend and prepares only its selected configuration', async () => {
  for (const { packageName, version, routeFile, route, command, adapter } of [
    {
      packageName: 'next',
      version: '15.5.9',
      routeFile: 'app/page.tsx',
      route: 'export default function Page() { return null; }',
      command: 'next dev --port 3100',
      adapter: sourceAdapters.nextAppRouter(),
    },
    {
      packageName: 'react-router',
      version: '7.14.2',
      routeFile: 'app/routes.ts',
      route:
        "import { index } from '@react-router/dev/routes'; export default [index('home.tsx')];",
      command: 'react-router dev --port 3100',
      adapter: sourceAdapters.reactRouter(),
    },
  ] as const) {
    const dir = await project({
      'package.json': JSON.stringify({
        dependencies: { [packageName]: version },
        scripts: { dev: command },
      }),
      'package-lock.json': '{}',
      [routeFile]: route,
      [`node_modules/${packageName}/package.json`]: JSON.stringify({ name: packageName, version }),
    });
    const before = (await readdir(dir)).toSorted();
    const facts = await inspect(dir);
    expect(facts.webDiscovery?.level).toBe('N1');
    expect(facts.webDiscovery?.fingerprints.map(({ adapter: id }) => id)).toEqual([adapter.id]);
    expect(facts.frontend.managers.map(({ name }) => name)).toEqual(['npm']);
    expect(facts.frontend.scripts).toEqual([
      { name: 'dev', source: 'package.json#scripts.dev', fixedPort: 3100 },
    ]);
    const startPlan = adapter.planStart({
      projectRoot: dir,
      evidence: facts.frontend,
      manager: 'npm',
      script: 'dev',
    });
    expect(startPlan.ok).toBe(true);
    if (!startPlan.ok) throw new Error('Expected the evidenced start plan');
    const service = await serviceFromStartPlan(startPlan.plan, dir);
    await write(
      manifest.plan().service('site', { ...service, webClient: { driver: 'playwright' } }),
      join(dir, 'tinfra.config.ts'),
    );
    const text = await readFile(join(dir, 'tinfra.config.ts'), 'utf8');
    expect(text).toContain("['npm', 'run', 'dev']");
    expect(text).toContain('listen: { port: 3100 }');
    expect(text).toContain('client: web.bind(playwright())');
    expect((await readdir(dir)).toSorted()).toEqual([...before, 'tinfra.config.ts'].toSorted());
  }
});

it('reports ambiguous and unavailable installed targets without guessing', async () => {
  const dir = await project({
    'package.json': JSON.stringify({ dependencies: { next: '15.5.9', 'react-router': '7.14.2' } }),
    'app/page.tsx': 'export default function Page() { return null; }',
    'app/routes.ts':
      "import { index } from '@react-router/dev/routes'; export default [index('home.tsx')];",
    'node_modules/next/package.json': JSON.stringify({ name: 'next', version: '15.5.9' }),
    'node_modules/react-router/package.json': JSON.stringify({
      name: 'react-router',
      version: '7.14.2',
    }),
  });
  const ambiguous = await inspect(dir);
  expect(ambiguous.webDiscovery?.fingerprints.map(({ adapter }) => adapter)).toEqual([
    'next-app-router',
    'react-router-framework',
  ]);
  const partial = await project({
    'package.json': JSON.stringify({ dependencies: { next: '15.5.9', 'react-router': '7.14.2' } }),
    'app/page.tsx': 'export default function Page() { return null; }',
    'node_modules/next/package.json': JSON.stringify({ name: 'next', version: '15.5.9' }),
  });
  const incomplete = await inspect(partial);
  expect(incomplete.webDiscovery?.fingerprints.map(({ adapter }) => adapter)).toEqual([
    'next-app-router',
  ]);
  expect(incomplete.webDiscovery?.diagnostics.map(({ code }) => code)).toContain(
    'UNVERIFIED_VERSION',
  );
  expect(existsSync(join(partial, 'tinfra.config.ts'))).toBe(false);
  const unavailable = await project({
    'package.json': JSON.stringify({ dependencies: { next: '15.5.9' } }),
    'app/page.tsx': 'export default function Page() { return null; }',
  });
  const unknown = await inspect(unavailable);
  expect(unknown.webDiscovery?.level).toBeUndefined();
  expect(unknown.webDiscovery?.fingerprints).toEqual([]);
  expect(unknown.webDiscovery?.diagnostics.map(({ code }) => code)).toContain('UNVERIFIED_VERSION');
  const mismatched = await project({
    'package.json': JSON.stringify({ dependencies: { next: '15.5.9' } }),
    'node_modules/next/package.json': JSON.stringify({
      name: 'another-package',
      version: '15.5.9',
    }),
  });
  const wrongIdentity = await inspect(mismatched);
  expect(wrongIdentity.webDiscovery?.fingerprints).toEqual([]);
  expect(wrongIdentity.webDiscovery?.diagnostics.map(({ code }) => code)).toContain(
    'UNVERIFIED_VERSION',
  );
  const privateVersion = 'private-package-version-value';
  const unsupported = await project({
    'package.json': JSON.stringify({ dependencies: { next: '15.5.9' } }),
    'node_modules/next/package.json': JSON.stringify({ name: 'next', version: privateVersion }),
  });
  const privateFacts = await inspect(unsupported);
  expect(privateFacts.webDiscovery?.diagnostics.map(({ code }) => code)).toContain(
    'UNSUPPORTED_VERSION',
  );
  expect(JSON.stringify(privateFacts)).not.toContain(privateVersion);
  expect(existsSync(join(unavailable, 'tinfra.config.ts'))).toBe(false);
  expect(existsSync(join(dir, 'tinfra.config.ts'))).toBe(false);
});

const start = (cwd: string): StartPlan => ({
  command: ['node', 'server.js'],
  cwd,
  env: { PORT: '4173', MODE: 'dev' },
  port: { kind: 'fixed', value: 4173 },
  readiness: { type: 'http', path: '/health' },
  diagnostics: [],
});

describe('fixed start plans', () => {
  it('converts and renders fixed-port data, reports drift without executing configuration', async () => {
    const dir = await project({});
    await mkdir(join(dir, 'app'));
    const file = join(dir, 'tinfra.config.ts');
    const config = `throw new Error('must not execute');`;
    await writeFile(file, config);
    const data = start(join(dir, 'app'));
    const spec = await serviceFromStartPlan(data, dir);
    expect(spec).toEqual({
      cwd: 'app',
      command: data.command,
      env: data.env,
      listen: { port: 4173 },
      ready: { type: 'http', path: '/health' },
    });
    expect(await compareStartPlan(data, spec, dir)).toEqual({
      differences: [],
      unverifiable: ['tinfra.config.ts'],
    });
    expect(
      await compareStartPlan(
        data,
        {
          ...spec,
          command: ['other'],
          listen: { port: 4000 },
          env: { PORT: manifest.secret('PORT'), EXTRA: 'x' },
        },
        dir,
      ),
    ).toEqual({
      differences: ['command', 'port', 'env.MODE', 'env.EXTRA'],
      unverifiable: ['tinfra.config.ts', 'env.PORT'],
    });
    expect(await readFile(file, 'utf8')).toBe(config);
    // A variable that `listen` sets counts as part of the environment the service gets.
    const listening = { ...spec, env: { MODE: 'dev' }, listen: { env: 'PORT', port: 4173 } };
    expect((await compareStartPlan(data, listening, dir)).differences).toEqual([]);
    const declared = manifest.plan().service('web', spec);
    expect(validate(declared)).toEqual([]);
    const output = join(dir, 'new.config.ts');
    await write(declared, output);
    expect(await readFile(output, 'utf8')).toContain('listen: { port: 4173 }');
    expect(
      (await compareStartPlan(data, { ...spec, ready: { type: 'tcp' } }, dir)).differences,
    ).toContain('readiness');
    expect(
      validate(manifest.plan().service('web', { ...spec, listen: { port: 65_536 } })).map(
        (p) => p.code,
      ),
    ).toContain('bad-port');
  });

  it('rejects cwd escapes including symlinks', async () => {
    const dir = await project({});
    const outside = await project({});
    await symlink(outside, join(dir, 'link'));
    await expect(serviceFromStartPlan(start(outside), dir)).rejects.toThrow('leaves the project');
    await expect(serviceFromStartPlan(start(join(dir, 'link')), dir)).rejects.toThrow(
      'leaves the project',
    );
    const missing = join(dir, 'missing');
    await expect(serviceFromStartPlan(start(missing), dir)).rejects.toMatchObject({
      code: 'cwd_unavailable',
    });
    const spec = await serviceFromStartPlan(start(dir), dir);
    expect((await compareStartPlan(start(missing), spec, dir)).unverifiable).toContain('cwd');
    expect(
      (await compareStartPlan(start(dir), { ...spec, cwd: 'missing' }, dir)).unverifiable,
    ).toContain('cwd');
  });

  it('honors cancellation while checking plan directories', async () => {
    const dir = await project({});
    const data = start(dir);
    const spec = await serviceFromStartPlan(data, dir);
    const signal = AbortSignal.abort();
    await expect(serviceFromStartPlan(data, dir, { signal })).rejects.toBeDefined();
    await expect(compareStartPlan(data, spec, dir, { signal })).rejects.toBeDefined();
  });
});

describe('fixed start plan probes', () => {
  it('rejects invalid fixed-port combinations before writing or probing', async () => {
    const dir = await project({});
    const marker = join(dir, 'executed');
    const command = [
      process.execPath,
      '-e',
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '')`,
    ];
    for (const spec of [
      {
        command,
        listen: { env: 'PORT', port: 4173 },
        env: { PORT: '{port}' },
        ready: { type: 'tcp' } as const,
      },
      { command, listen: { port: 4173 }, ready: { type: 'started' } as const },
    ]) {
      const declared = manifest.plan().service('web', spec);
      const output = join(dir, 'invalid.config.ts');
      await expect(write(declared, output)).rejects.toMatchObject({ code: 'invalid_manifest' });
      expect((await probe(declared, { root: dir, confirm: true })).ok).toBe(false);
      expect(existsSync(output)).toBe(false);
      expect(existsSync(marker)).toBe(false);
    }
  });

  it('requires consent before running a converted plan', async () => {
    const dir = await project({});
    const marker = join(dir, 'executed');
    const data = {
      ...start(dir),
      command: [
        process.execPath,
        '-e',
        `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '')`,
      ],
    };
    const result = await probe(
      manifest.plan().service('web', await serviceFromStartPlan(data, dir)),
      {
        root: dir,
      },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.map((p) => p.code)).toContain('consent-required');
    expect(existsSync(marker)).toBe(false);
  });

  it('probes the converted service on its fixed port and stops it afterwards', async () => {
    const dir = await project({});
    const reservation = createServer();
    await new Promise<void>((resolve, reject) => {
      reservation.once('error', reject);
      reservation.listen(0, '127.0.0.1', resolve);
    });
    const address = reservation.address();
    if (address === null || typeof address === 'string') throw new Error('No TCP port');
    const port = address.port;
    await new Promise<void>((resolve, reject) => {
      reservation.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
    const data: StartPlan = {
      ...start(dir),
      port: { kind: 'fixed', value: port },
      env: { PORT: String(port), MODE: 'dev' },
      command: [
        process.execPath,
        '-e',
        "require('node:http').createServer((_, r) => r.end('ok')).listen(Number(process.env.PORT), '127.0.0.1')",
      ],
    };
    const result = await probe(
      manifest.plan().service('web', await serviceFromStartPlan(data, dir)),
      {
        root: dir,
        confirm: true,
        deadlineMs: 10000,
      },
    );
    expect(result).toEqual({ ok: true, ready: ['web'] });
    await new Promise<void>((resolve, reject) => {
      reservation.once('error', reject);
      reservation.listen(port, '127.0.0.1', resolve);
    });
    await new Promise<void>((resolve, reject) => {
      reservation.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  });
});
