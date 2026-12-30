import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { components } from '../../../src/project';
import {
  defineComponent,
  defineComponentResource,
  componentSources,
  conformance,
} from '../../../src/runtime';

/** `extra` runs at startup, which is how the broken service below writes beside its files. */
const service = (extra: string) => `import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
export const protocol = 1;
export async function start({ inputs }) {
  ${extra}
  const server = createServer((_, response) => response.end(inputs.greeting));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { outputs: { url: 'http://127.0.0.1:' + server.address().port } };
}
`;

const before = process.env['TINFRA_CACHE_DIR'];
const root = await mkdtemp(join(tmpdir(), 'tinfra-conformance-'));

async function greeter(id: string, extra: string) {
  const cwd = await mkdtemp(join(root, `${id}-`));
  await writeFile(join(cwd, 'index.mjs'), service(extra));
  await writeFile(join(cwd, 'NOTICE'), 'notice\n');
  const component = defineComponent({
    id,
    source: componentSources.local(),
    manifest: {
      version: '1.0.0',
      license: 'MIT',
      notices: ['NOTICE'],
      files: ['index.mjs', 'NOTICE'],
      entry: 'index.mjs',
    },
  });
  await components.lock({ cwd, components: [component] });
  return () =>
    defineComponentResource({
      name: id,
      component,
      cwd,
      outputs: ['url'],
      inputs: { greeting: 'hello' },
      ready: { type: 'http', path: '/' },
    });
}

process.env['TINFRA_CACHE_DIR'] = join(root, 'cache');
const good = await greeter('greeter', '');
const writer = await greeter(
  'writer',
  `writeFileSync(new URL('./state', import.meta.url), 'data');`,
);

beforeAll(() => void (process.env['TINFRA_CACHE_DIR'] = join(root, 'cache')));
afterAll(async () => {
  if (before === undefined) delete process.env['TINFRA_CACHE_DIR'];
  else process.env['TINFRA_CACHE_DIR'] = before;
  await rm(root, { recursive: true, force: true });
});

describe('a conforming third-party service', () => {
  for (const check of conformance.componentResource({ resource: good }))
    it(check.name, () => check.run(), 60_000);
});

it('fails a service that writes among its cached files', async () => {
  const check = conformance
    .componentResource({ resource: writer })
    .find(({ name }) => name === 'leaves the cached files unchanged');
  await expect(check?.run()).rejects.toThrow('use changed the cached files');
}, 60_000);
