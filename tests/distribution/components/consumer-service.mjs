// A third party's component service, written outside the repository with public exports only:
// packed, pulled, then bound and used offline, through `tinfra` and through `@tinfra/kit`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import * as sdk from 'tinfra';
import * as kit from '@tinfra/kit';

const entry = `
import { createServer } from 'node:http';
export const protocol = 1;
export async function start({ inputs }) {
  const server = createServer((_, response) => response.end(inputs.greeting));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { outputs: { url: 'http://127.0.0.1:' + server.address().port } };
}
`;

const declaration = `
import { defineComponent, localFiles } from 'tinfra';
export default defineComponent({
  id: 'third-party',
  source: localFiles(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['index.mjs', 'NOTICE'], entry: 'index.mjs', runtimes: ['node'] },
});
`;

/**
 * @param {string} from
 * @param {import('tinfra').PackedComponent} packed
 */
const project = (from, packed) => `
import { readFileSync } from 'node:fs';
import { defineComponent, localFiles, tinfra } from 'tinfra';
import { defineComponentResource } from '${from}';
const component = defineComponent({
  id: 'third-party',
  source: localFiles(${JSON.stringify(dirname(packed.archive))}),
  manifest: JSON.parse(readFileSync(${JSON.stringify(packed.descriptor)}, 'utf8')),
});
export const service = () => defineComponentResource({
  name: 'third-party',
  component,
  cwd: ${JSON.stringify(dirname(packed.descriptor))},
  outputs: ['url'],
  inputs: { greeting: 'hello' },
  ready: { type: 'http', path: '/' },
});
export default tinfra.bind('greeter', service());
`;

/** @param {string} from */
const use = (from) => `
import assert from 'node:assert/strict';
import { runComponentResourceConformance } from '${from}';
import project, { service } from './project.mjs';
{
  await using env = await project.start(['greeter']);
  assert.equal(await (await fetch(env.greeter.url)).text(), 'hello');
}
for (const check of runComponentResourceConformance({ resource: service })) await check.run();
`;

for (const [from, api] of Object.entries({ tinfra: sdk, '@tinfra/kit': kit })) {
  const root = join(process.cwd(), 'service-' + from.replace(/\W/g, ''));
  const author = join(root, 'author');
  const consumer = join(root, 'consumer');
  await mkdir(author, { recursive: true });
  await mkdir(consumer, { recursive: true });
  await writeFile(join(author, 'index.mjs'), entry);
  await writeFile(join(author, 'NOTICE'), 'notice');
  await writeFile(join(author, 'components.mjs'), declaration);
  const components = await api.loadComponents({ cwd: author, file: 'components.mjs' });
  const options = { cwd: author, components };
  await api.components.lock(options);
  await api.components.build(options);
  const [packed] = await api.components.pack(options);

  await writeFile(join(consumer, 'package.json'), '{"type":"module"}');
  await writeFile(join(consumer, 'project.mjs'), project(from, packed));
  await writeFile(join(consumer, 'tinfra.config.ts'), "export { default } from './project.mjs';\n");
  await writeFile(join(consumer, 'use.mjs'), use(from));
  process.env.TINFRA_CACHE_DIR = join(root, 'cache');
  const selected = await api.projectComponents({ cwd: consumer, bindings: ['greeter'] });
  const [pulled] = await api.cache.pull({ cwd: consumer, components: selected });
  assert.equal(pulled.cached, false);
  // Without the archive, only the cache can serve the offline start.
  await rm(packed.archive);
  execFileSync(process.execPath, ['use.mjs'], {
    cwd: consumer,
    env: { ...process.env, TINFRA_OFFLINE: '1' },
    stdio: 'inherit',
  });
}
