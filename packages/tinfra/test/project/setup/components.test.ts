import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { components } from '../../../src/project';

const entry = JSON.stringify(resolve('packages/tinfra/src/index.ts'));
const adapters = JSON.stringify(resolve('packages/tinfra/src/runtime/index.ts'));
let cwd = '';

const config = `import { tinfra } from ${entry};
import { defineComponent, defineComponentResource, componentSources } from ${adapters};
const component = (id, version = '1.0.0') => defineComponent({
  id,
  source: componentSources.local(),
  manifest: { version, license: 'MIT', notices: ['NOTICE'], files: ['index.mjs', 'NOTICE'], entry: 'index.mjs' },
});
const resource = (of) => defineComponentResource({ name: 'service', component: of, outputs: ['url'], cwd: import.meta.dirname });
const shared = component('shared');
export default tinfra
  .bind('a', resource(shared))
  .bind('b', resource(component('shared')))
  .bind('other', resource(component('other')))
  .bind('app', ({ a, b }) => ({ ...resource(shared), dependsOn: [a, b] }))
  .bind('next', resource(component('shared', '2.0.0')));
`;

beforeAll(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'tinfra-components-'));
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'tinfra.config.ts'), config);
});
afterAll(() => rm(cwd, { recursive: true, force: true }));

const selected = async (bindings?: readonly string[]) =>
  (await components.project({ cwd, ...(bindings ? { bindings } : {}) })).map(
    ({ id, manifest }) => `${id}@${'version' in manifest && manifest.version}`,
  );

it('selects bindings with their dependencies and lists a shared component once', async () => {
  expect(await selected(['app'])).toEqual(['shared@1.0.0']);
  expect(await selected(['other', 'b'])).toEqual(['shared@1.0.0', 'other@1.0.0']);
});

it('rejects an unknown binding', async () => {
  await expect(selected(['missing'])).rejects.toThrow('Unknown binding "missing"');
});

it('names the bindings whose components one lock cannot tell apart', async () => {
  await expect(selected()).rejects.toThrow(
    'Bindings "a" and "next" use different components with the id "shared"',
  );
  await expect(selected(['next', 'b'])).rejects.toThrow(/Bindings "(b|next)" and "(b|next)"/);
});
