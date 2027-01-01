import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { web } from 'tinfra/protocols';
import type { WebClient } from 'tinfra/protocols';
import type { WebEvidence } from '../../src/sources/core/adapter';
import type { WebDriver, WebDiscoveryAdapter } from 'tinfra/adapters';
import { checkProjects, generateProjects, testProjects } from 'tinfra/project';
import { context } from '../../src/project/generation/adapters';
import { planAutomaticWeb } from '../../src/project/generation/prepare';
import { planProjectView } from '../../src/project/generation/view';
import {
  checkObservedArtifacts,
  observeConfiguredWeb,
  resolveWebModel,
} from '../../src/project/observation';

const resources = resolve('packages/tinfra/src/infrastructure/index.ts');

type ObservedModel = {
  readonly 'page-root': {
    readonly elements: {
      readonly 'element-button-greet': {
        readonly locator: { readonly by: 'role'; readonly role: 'button' };
      };
    };
  };
};
const close = async () => {};

function observation(evidence: readonly WebEvidence[]): WebDiscoveryAdapter {
  return {
    id: 'test-observation',
    level: 'N0',
    detect: async () => ({ matched: true, diagnostics: [] }),
    discover: async () => ({ evidence, diagnostics: [] }),
  };
}
async function assertConsumer(cwd: string, signal: AbortSignal) {
  let launches = 0;
  const calls: unknown[] = [];
  const bodyCapabilities = { request: false, response: false };
  const driver: WebDriver = {
    name: 'fixture',
    bodyCapabilities,
    async launch() {
      launches++;
      return {
        bodyCapabilities,
        close,
        [Symbol.asyncDispose]: close,
        async newContext() {
          return {
            events: (async function* () {})(),
            close,
            [Symbol.asyncDispose]: close,
            async newPage() {
              return {
                native: null,
                async goto(url) {
                  calls.push(url);
                },
                url: () => 'http://localhost:43993/',
                async enumerate() {
                  throw new Error('Unexpected enumeration');
                },
                locate(locator) {
                  calls.push(locator);
                  return {
                    async click() {
                      calls.push('click');
                    },
                    async fill() {
                      throw new Error('Unexpected fill');
                    },
                    async text() {
                      throw new Error('Unexpected text');
                    },
                    async waitFor() {
                      throw new Error('Unexpected wait');
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const factory = web.bind(driver);
  const opening = { binding: 'observedFixture', signal, outputRoot: '.tinfra', outputProject: cwd };
  const open = async () => {
    await using client = await factory({ url: 'http://localhost:43993' }, opening);
    if (!modeled<WebClient<unknown, ObservedModel>>(client)) throw new Error('not a web client');
    const page = await client.open('page-root');
    await page.ui['element-button-greet'].click();
  };
  await open();
  expect(calls).toEqual([
    'http://localhost:43993/',
    { by: 'role', role: 'button', name: 'Greet', exact: true },
    'click',
  ]);
  const evidence = join(cwd, '.tinfra/observedFixture/discovery.json');
  const originalEvidence = readFileSync(evidence, 'utf8');
  writeFileSync(evidence, `${originalEvidence} `);
  await expect(open()).rejects.toThrow('stale');
  expect(launches).toBe(1);
  const manifestPath = join(cwd, '.tinfra/observedFixture/tinfra-manifest.json');
  const originalManifest = readFileSync(manifestPath, 'utf8');
  const changedEvidence = originalEvidence.replace('"protocol": "web"', '"protocol": "changed"');
  const manifest: unknown = JSON.parse(originalManifest);
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('files' in manifest) ||
    typeof manifest.files !== 'object' ||
    manifest.files === null
  )
    throw new Error('Invalid manifest');
  Object.assign(manifest.files, {
    'discovery.json': createHash('sha256').update(changedEvidence).digest('hex'),
  });
  writeFileSync(evidence, changedEvidence);
  writeFileSync(manifestPath, JSON.stringify(manifest));
  await expect(open()).rejects.toThrow('stale');
  expect(launches).toBe(1);
  writeFileSync(evidence, originalEvidence);
  writeFileSync(manifestPath, originalManifest);
}

async function assertChangedRoutes(cwd: string, router: boolean) {
  if (router) {
    const routes = join(cwd, 'app', 'routes.ts');
    const original = readFileSync(routes, 'utf8');
    writeFileSync(
      routes,
      `import { index, route } from '@react-router/dev/routes'; export default [index('home.tsx'), route('changed', 'changed.tsx')];`,
    );
    await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
    writeFileSync(routes, original);
  } else {
    mkdirSync(join(cwd, 'app', 'changed'));
    writeFileSync(join(cwd, 'app', 'changed', 'page.tsx'), 'export default function Page() {}');
    await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
    rmSync(join(cwd, 'app', 'changed'), { recursive: true });
  }
}

async function assertSavedEvidence(
  cwd: string,
  files: readonly string[],
  started: string,
  router: boolean,
) {
  const before = files.map((file) => readFileSync(join(cwd, file), 'utf8'));
  const checked = await checkProjects({ cwd });
  expect(checked.find((item) => item.project === 'observedFixture')?.unknown).toEqual(files);
  const testFile = join(cwd, 'saved-evidence.test.mjs');
  const ran = join(cwd, 'test-ran');
  writeFileSync(
    testFile,
    `import { test } from 'node:test'; import { writeFileSync } from 'node:fs'; test('runs', () => writeFileSync(${JSON.stringify(ran)}, 'yes'));\n`,
  );
  const result = spawnSync(
    'node',
    [
      resolve('packages/cli/dist/commands/bin.js'),
      'test',
      '--runner=node:test',
      '--only=noop',
      testFile,
    ],
    {
      cwd,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        PATH: process.env.PATH?.split(delimiter)
          .filter((entry) => !basename(entry).startsWith('bun-node-'))
          .join(delimiter),
      },
    },
  );
  expect(result.status, result.stderr + result.stdout).toBe(0);
  expect(result.stderr).toContain('Live state and application/service changes were not verified');
  expect(readFileSync(ran, 'utf8')).toBe('yes');
  expect(existsSync(started)).toBe(false);
  expect(files.map((file) => readFileSync(join(cwd, file), 'utf8'))).toEqual(before);
  for (const file of files) {
    const path = join(cwd, file);
    const content = readFileSync(path, 'utf8');
    writeFileSync(path, `${content} `);
    await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
    expect(existsSync(started)).toBe(false);
    writeFileSync(path, content);
    rmSync(path);
    await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
    expect(existsSync(started)).toBe(false);
    writeFileSync(path, content);
  }
  const manifestFile = join(cwd, '.tinfra/observedFixture/tinfra-manifest.json');
  const originalManifest = readFileSync(manifestFile, 'utf8');
  const manifest: unknown = JSON.parse(originalManifest);
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('sources' in manifest) ||
    !Array.isArray(manifest.sources)
  )
    throw new Error('Expected manifest sources');
  const sources: readonly unknown[] = manifest.sources;
  const source = sources[0];
  if (typeof source !== 'object' || source === null) throw new Error('Expected manifest source');
  Object.assign(source, { sha256: '0'.repeat(64) });
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
  expect(existsSync(started)).toBe(false);
  writeFileSync(manifestFile, originalManifest);
  await assertChangedRoutes(cwd, router);
  expect(existsSync(started)).toBe(false);
}

function setupFramework(cwd: string, framework: string) {
  mkdirSync(join(cwd, 'app'), { recursive: true });
  const router = framework === 'react-router';
  const version = router ? '7.14.2' : '15.5.9';
  mkdirSync(join(cwd, 'node_modules', framework), { recursive: true });
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ type: 'module', dependencies: { [framework]: version } }),
  );
  writeFileSync(
    join(cwd, 'node_modules', framework, 'package.json'),
    JSON.stringify({ name: framework, version }),
  );
  if (router) {
    writeFileSync(
      join(cwd, 'app', 'routes.ts'),
      `import { index } from '@react-router/dev/routes'; export default [index('home.tsx')];`,
    );
    writeFileSync(join(cwd, 'react-router.config.ts'), 'export default {};');
  } else {
    writeFileSync(join(cwd, 'app', 'page.tsx'), 'export default function Page() {}');
    writeFileSync(join(cwd, 'next.config.ts'), 'export default {};');
  }
  return router;
}

async function assertIncompleteCoverage(
  cwd: string,
  framework: string,
  started: string,
  signal: AbortSignal,
) {
  const router = framework === 'react-router';
  const unsupported = router ? join(cwd, 'app', 'routes.ts') : join(cwd, 'app', 'linked-page.tsx');
  const originalRoutes = router ? readFileSync(unsupported, 'utf8') : undefined;
  if (router)
    writeFileSync(
      unsupported,
      `import { index } from '@react-router/dev/routes'; export default [index('home.tsx'), ...dynamicRoutes];`,
    );
  else symlinkSync('page.tsx', unsupported);
  expect((await resolveWebModel(cwd, signal)).staticCoverage).toBe('incomplete');
  await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
  expect(existsSync(started)).toBe(false);
  if (originalRoutes !== undefined) writeFileSync(unsupported, originalRoutes);
  else rmSync(unsupported);
  const installedManifest = join(cwd, 'node_modules', framework, 'package.json');
  const installed = readFileSync(installedManifest, 'utf8');
  writeFileSync(installedManifest, JSON.stringify({ name: framework, version: '0.0.0' }));
  expect((await resolveWebModel(cwd, signal)).staticCoverage).toBe('unknown');
  await expect(testProjects({ cwd, runner: 'node:test' })).rejects.toThrow();
  expect(existsSync(started)).toBe(false);
  writeFileSync(installedManifest, installed);
}

async function assertTransferredEvidence(
  cwd: string,
  framework: string,
  files: readonly string[],
  signal: AbortSignal,
) {
  const transferred = mkdtempSync(join(tmpdir(), 'tinfra-observed-transfer-'));
  try {
    setupFramework(transferred, framework);
    writeFileSync(
      join(transferred, 'tinfra.config.ts'),
      readFileSync(join(cwd, 'tinfra.config.ts'), 'utf8').replaceAll(cwd, transferred),
    );
    cpSync(join(cwd, '.tinfra'), join(transferred, '.tinfra'), { recursive: true });
    for (const file of files) {
      expect(readFileSync(join(transferred, file), 'utf8')).not.toContain(cwd);
    }
    await assertConsumer(transferred, signal);
    await assertSavedEvidence(
      transferred,
      files,
      join(transferred, 'started'),
      framework === 'react-router',
    );
  } finally {
    rmSync(transferred, { force: true, recursive: true });
  }
}

it.each(['next', 'react-router'])(
  'preserves observed artifacts with %s configuration and refuses rejected live consent',
  async (framework) => {
    const cwd = mkdtempSync(join(tmpdir(), 'tinfra-observed-protection-'));
    try {
      const router = setupFramework(cwd, framework);
      const entry = resolve('packages/tinfra/src/index.ts');
      const started = join(cwd, 'started');
      writeFileSync(
        join(cwd, 'tinfra.config.ts'),
        `import { tinfra } from ${JSON.stringify(entry)}; import { service, external } from ${JSON.stringify(resources)}; export default tinfra.bind('observedFixture', service({ command: ['node', '-e', ${JSON.stringify(`require('fs').writeFileSync(${JSON.stringify(started)}, 'yes')`)}], cwd: ${JSON.stringify(cwd)}, listen: { port: 43993 }, ready: { type: 'http', path: '/' } }), { source: { kind: 'web', driver: 'playwright' } }).bind('noop', external({ url: 'http://127.0.0.1:1' }));`,
      );
      const project = await context({ cwd });
      const metadata = project.tinfra.webBinding('observedFixture');
      if (!metadata) throw new Error('Expected web binding');
      const model = await resolveWebModel(
        cwd,
        project.signal,
        observation([
          {
            kind: 'page',
            subject: 'http://example.test/#page-0',
            value: true,
            provenance: { kind: 'observed', source: 'http://example.test/' },
          },
          {
            kind: 'element',
            subject: 'http://example.test/#page-0-element-button',
            value: { role: 'button', name: 'Greet' },
            provenance: { kind: 'observed', source: 'http://example.test/' },
          },
        ]),
      );
      expect(model.result.diagnostics.map(({ code }) => code)).toContain(
        'UNANALYZED_CONFIGURATION',
      );
      const plan = await planAutomaticWeb({
        cwd,
        tinfra: project.tinfra,
        signal: project.signal,
        type: undefined,
        project: undefined,
        hasConfiguredWeb: true,
        bindingName: 'observedFixture',
        observe: async () => model,
      });
      if (!plan) throw new Error('Expected web plan');
      await plan.write();
      // Written by hand here, as `generate` would write it after the model.
      await (await planProjectView(project))?.write();
      for (const staticCoverage of ['incomplete', 'unknown', undefined] as const) {
        expect(
          await checkObservedArtifacts(
            cwd,
            plan.files,
            { ...model, staticCoverage },
            async (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
          ),
        ).toEqual({ unknown: true, missing: [], stale: plan.files });
      }
      expect(model.staticCoverage).toBe('complete');
      expect(model.result.diagnostics.map(({ code }) => code)).toContain('WEB-LOCATOR-STATE-BOUND');
      await assertIncompleteCoverage(cwd, framework, started, project.signal);
      const before = plan.files.map((file) => readFileSync(join(cwd, file), 'utf8'));
      await assertConsumer(cwd, project.signal);
      await assertTransferredEvidence(cwd, framework, plan.files, project.signal);
      await assertSavedEvidence(cwd, plan.files, started, router);
      await expect(generateProjects({ cwd })).rejects.toThrow(
        'cannot be replaced by static generation',
      );
      expect(plan.files.map((file) => readFileSync(join(cwd, file), 'utf8'))).toEqual(before);
      await expect(
        observeConfiguredWeb(
          project.tinfra,
          { name: 'observedFixture', metadata },
          project.signal,
          () => false,
        ),
      ).rejects.toThrow('not authorized');
      await expect(
        testProjects({
          cwd,
          generate: true,
          runner: 'node:test',
          onWebConsent: async () => false,
        }),
      ).rejects.toThrow('not authorized');
      expect(plan.files.map((file) => readFileSync(join(cwd, file), 'utf8'))).toEqual(before);
      expect(existsSync(started)).toBe(false);
    } finally {
      rmSync(cwd, { force: true, recursive: true });
    }
  },
  120_000,
);

/** The types a project view gives a client; the value is the same. */
function modeled<Client extends object>(client: object): client is Client {
  return 'open' in client;
}
