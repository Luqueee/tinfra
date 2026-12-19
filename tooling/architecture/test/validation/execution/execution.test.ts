import path from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { makeDirectory, removeTree, tempDir } from '../policy-fixture';
import {
  checkModuleEdge,
  executionDiagnostics,
  moduleFor,
  registryDiagnostics,
} from '../../../src/validation';
import type { Diagnostic, ModuleRecord, Registry } from '../../../src/validation';

const roots: string[] = [];
async function fixture(): Promise<{
  root: string;
  registry: Registry;
  file: string;
  parent: ModuleRecord;
  child: ModuleRecord;
}> {
  const root = await tempDir('tinfra-execution-');
  roots.push(root);
  const registry: Registry = {
    version: 1,
    packages: [
      {
        name: '@tinfra/test',
        path: 'packages/test',
        dependencies: [],
        entryPoints: ['packages/test/src/index.ts'],
        modules: ['parent', 'child'],
      },
    ],
    modules: [
      {
        id: 'parent',
        package: '@tinfra/test',
        path: 'packages/test/src/parent',
        entryPoints: ['packages/test/src/parent/index.ts'],
        allowedModules: ['child'],
      },
      {
        id: 'child',
        package: '@tinfra/test',
        path: 'packages/test/src/parent/child',
        entryPoints: ['packages/test/src/parent/child/index.ts'],
        allowedModules: [],
        pure: true,
      },
    ],
    externalDependencies: ['effect'],
  };
  const [parent, child] = registry.modules;
  if (!parent || !child) throw new Error('Missing fixture modules');
  const file = path.join(root, 'packages/test/src/parent/child/value.ts');
  await makeDirectory(path.dirname(file));
  await Bun.write(file, '');
  return { root, registry, file, parent, child };
}
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});

it('requires a registered boundary for imported Effect runners', async () => {
  const { root, registry, file, child } = await fixture();
  await Bun.write(
    file,
    "import { Effect as E } from 'effect';\nimport { runSync as run } from 'effect/Effect';\nE.runPromise(task); run(task); E.map(task, f);",
  );
  expect(executionDiagnostics(root, [file], registry).map((item) => item.ruleId)).toEqual([
    'EFFECT-001',
    'EFFECT-001',
  ]);
  child.pure = false;
  child.effectExecution = true;
  expect(executionDiagnostics(root, [file], registry)).toEqual([]);
});

it('detects namespace and destructured runner aliases at execution boundaries', async () => {
  const { root, registry, file, child } = await fixture();
  await Bun.write(
    file,
    `import * as fx from 'effect';
import * as EffectModule from 'effect/Effect';
const { Effect: E } = fx;
const alias = E;
const { runPromise: run } = alias;
const sync = EffectModule.runSync;
fx.Effect.runFork(task);
run(task);
sync(task);
E.map(task, f);`,
  );
  expect(executionDiagnostics(root, [file], registry).map((item) => item.ruleId)).toEqual([
    'EFFECT-001',
    'EFFECT-001',
    'EFFECT-001',
  ]);
  child.pure = false;
  child.effectExecution = true;
  expect(executionDiagnostics(root, [file], registry)).toEqual([]);
});

it('rejects statically named computed runner calls and aliases', async () => {
  const { root, registry, file, child } = await fixture();
  await Bun.write(
    file,
    "import { Effect } from 'effect'; const run = Effect['runSync']; Effect['runPromise'](task); run(task); Effect['map'](task, f);",
  );
  expect(executionDiagnostics(root, [file], registry).map((item) => item.ruleId)).toEqual([
    'EFFECT-001',
    'EFFECT-001',
  ]);
  child.pure = false;
  child.effectExecution = true;
  expect(executionDiagnostics(root, [file], registry)).toEqual([]);
});

it('detects literal dynamic imports and computed namespace aliases', async () => {
  const { root, registry, file, child } = await fixture();
  await Bun.write(
    file,
    `const fx = await import('effect');
const pkg = fx;
const E = pkg['Effect'];
const { ['runSync']: sync } = E;
const { Effect: { ['runFork']: fork } } = await import('effect');
const module = await import('effect/Effect');
const { runPromise: run } = module;
(await import('effect'))['Effect']['runPromise'](task);
(await import('effect/Effect')).runSync(task);
sync(task); fork(task); run(task);
E['map'](task, f);
const other = await import('other');
other.Effect.runSync(task);
pkg['NotEffect'].runSync(task);
E['constructor'](task);`,
  );
  expect(executionDiagnostics(root, [file], registry).map((item) => item.ruleId)).toEqual([
    'EFFECT-001',
    'EFFECT-001',
    'EFFECT-001',
    'EFFECT-001',
    'EFFECT-001',
  ]);
  child.pure = false;
  child.effectExecution = true;
  expect(executionDiagnostics(root, [file], registry)).toEqual([]);
});

it('rejects direct platform and I/O in pure modules while allowing pure operations', async () => {
  const { root, registry, file, child } = await fixture();
  await Bun.write(
    file,
    "import { readFile } from 'node:fs/promises';\nfetch(url); process.env;\nMath.max(1, 2);",
  );
  expect(executionDiagnostics(root, [file], registry).map((item) => item.ruleId)).toEqual([
    'PURE-001',
    'PURE-001',
    'PURE-001',
  ]);
  child.pure = false;
  expect(executionDiagnostics(root, [file], registry)).toEqual([]);
});

it('assigns nested files to the most specific owner and enforces entries and edges', async () => {
  const { root, registry, file, parent } = await fixture();
  const parentFile = path.join(root, 'packages/test/src/parent/source.ts');
  const entry = path.join(root, 'packages/test/src/parent/child/index.ts');
  const diagnostics: Diagnostic[] = [];
  const context = { root, registry, options: {}, diagnostics };
  expect(moduleFor(file, registry.modules, root)?.id).toBe('child');
  checkModuleEdge({ file: parentFile, target: entry, specifier: './child' }, context);
  expect(diagnostics).toEqual([]);
  checkModuleEdge({ file: parentFile, target: file, specifier: './child/value' }, context);
  expect(diagnostics.map((item) => item.ruleId)).toEqual(['MODULE-002']);
  parent.allowedModules = [];
  checkModuleEdge({ file: parentFile, target: entry, specifier: './child' }, context);
  expect(diagnostics.map((item) => item.ruleId)).toEqual(['MODULE-002', 'MODULE-001']);
});

it('requires a registered immediate parent and prevents claiming child entries', async () => {
  const { root, registry, parent, child } = await fixture();
  for (const entry of [...parent.entryPoints, ...child.entryPoints])
    await Bun.write(path.join(root, entry), '');
  expect(
    (await registryDiagnostics(root, registry)).filter((item) => item.path === child.path),
  ).toEqual([]);
  expect(
    (await registryDiagnostics(root, registry)).filter((item) =>
      item.message.includes('owned by nested module'),
    ),
  ).toEqual([]);
  parent.entryPoints.push('packages/test/src/parent/child/index.ts');
  expect(
    (await registryDiagnostics(root, registry)).some((item) =>
      item.message.includes('owned by nested module'),
    ),
  ).toBe(true);
  registry.modules = [child];
  expect(
    (await registryDiagnostics(root, registry)).some((item) =>
      item.message.includes('under package src/'),
    ),
  ).toBe(true);
});
