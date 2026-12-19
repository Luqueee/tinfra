import path from 'node:path';
import { afterEach, expect, it } from 'bun:test';
import { makeDirectory, removeTree, tempDir } from '../policy-fixture';
import { publicEffectDiagnostics } from '../../../src/validation';
import type { Registry } from '../../../src/validation';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await removeTree(root);
});
async function fixture(
  entry: string,
  implementation = '',
): Promise<{ root: string; registry: Registry }> {
  const root = await tempDir('public-effect-');
  roots.push(root);
  await makeDirectory(path.join(root, 'src'));
  await Bun.write(path.join(root, 'src/index.ts'), entry);
  await Bun.write(path.join(root, 'src/implementation.ts'), implementation);
  return {
    root,
    registry: {
      version: 1,
      packages: [
        { name: 'test', path: '.', dependencies: [], entryPoints: ['src/index.ts'], modules: [] },
      ],
      modules: [],
      externalDependencies: [],
    },
  };
}

it('rejects direct Effect exports and types through named public re-exports', async () => {
  const { root, registry } = await fixture(
    "export { Effect as Runtime } from 'effect';\nexport type { Result } from './implementation';",
    "import type { Effect as E } from 'effect';\nexport type Result = E.Effect<string>;",
  );
  const diagnostics = publicEffectDiagnostics(root, registry);
  expect(diagnostics.map((item) => item.ruleId)).toEqual(['EFFECT-002', 'EFFECT-002']);
  expect(diagnostics[0]?.message).toContain('framework-neutral');
  expect(diagnostics[1]?.path).toBe('src/implementation.ts');
});

it('rejects aliases and import types but leaves unexported internals and function bodies alone', async () => {
  const { root, registry } = await fixture(
    "import { Effect as E } from 'effect';\nexport { E as Runtime };\nexport type Result = import('effect/Effect').Effect<string>;\nexport function value(): string { return E.runSync(E.succeed('ok')); }\ntype Internal = E.Effect<string>;",
  );
  expect(publicEffectDiagnostics(root, registry).map((item) => item.line)).toEqual([2, 3]);
});

it('ignores unexported implementations and module entries not registered as package entries', async () => {
  const { root, registry } = await fixture(
    "export { value } from './implementation';",
    "import { Effect } from 'effect';\nexport function value(): Promise<string> { return Effect.runPromise(Effect.succeed('ok')); }\nexport type Internal = Effect.Effect<string>;",
  );
  expect(publicEffectDiagnostics(root, registry)).toEqual([]);
});

it('follows locally imported aliases and ignores property names matching an Effect import', async () => {
  const { root, registry } = await fixture(
    "import { exposed as alias } from './implementation';\nexport { alias };",
    "import type { Effect } from 'effect';\nexport type exposed = { Effect: string; value: Effect.Effect<string> };",
  );
  expect(publicEffectDiagnostics(root, registry).map((item) => item.path)).toEqual([
    'src/implementation.ts',
  ]);
  await Bun.write(
    path.join(root, 'src/implementation.ts'),
    "import type { Effect } from 'effect';\nexport type exposed = { Effect: string };",
  );
  expect(publicEffectDiagnostics(root, registry)).toEqual([]);
});
