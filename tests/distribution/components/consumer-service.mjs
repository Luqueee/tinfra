// A third party's component service, written outside the repository with public exports only and
// released as two versions on a loopback server: pulled, upgraded, then rolled back with the
// server gone, through `tinfra/project` and through `@tinfra/kit`, under the runtime running this file.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import * as sdk from 'tinfra/project';
import * as kit from '@tinfra/kit';

const run = promisify(execFile);
const runtime = process.versions.bun ? 'bun' : 'node';

/** @param {string} version */
const entry = (version) => `
import { createServer } from 'node:http';
export const protocol = 1;
export async function start({ inputs }) {
  const server = createServer((_, response) => response.end(inputs.greeting + ' from ${version}'));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { outputs: { url: 'http://127.0.0.1:' + server.address().port } };
}
`;

/** @param {string} version */
const declaration = (version) => `
import { defineComponent, componentSources } from 'tinfra/adapters';
export default defineComponent({
  id: 'third-party',
  source: componentSources.local(),
  manifest: { version: '${version}', license: 'MIT', notices: ['NOTICE'], files: ['index.mjs', 'NOTICE'], entry: 'index.mjs', runtimes: ['node', 'bun'] },
});
`;

/**
 * The consumer trusts whichever descriptor `component.json` holds.
 *
 * @param {string} base
 */
const project = (base) => `
import { readFileSync } from 'node:fs';
import { tinfra } from 'tinfra';
import { defineComponent, defineComponentResource, componentSources } from 'tinfra/adapters';
const component = defineComponent({
  id: 'third-party',
  source: componentSources.http('${base}'),
  manifest: JSON.parse(readFileSync(new URL('./component.json', import.meta.url), 'utf8')),
});
export const service = () => defineComponentResource({
  name: 'third-party',
  component,
  outputs: ['url'],
  inputs: { greeting: 'hello' },
  ready: { type: 'http', path: '/' },
});
export default tinfra.bind('greeter', service());
`;

/**
 * Arguments: the version expected, whether the cache already has it, and `conformance`.
 *
 * @param {string} from
 */
const use = (from) => `
import assert from 'node:assert/strict';
import { cache, components } from '${from}';
import { conformance } from 'tinfra/adapters';
import project, { service } from './project.mjs';
const [version, cached, suite] = process.argv.slice(2);
const selected = await components.project({ bindings: ['greeter'] });
const [pulled] = await cache.pull({ components: selected });
assert.equal(pulled.version, version);
assert.equal(String(pulled.cached), cached);
{
  await using env = await project.start({ needs: ['greeter'] });
  assert.equal(await (await fetch(env.values.greeter.url)).text(), 'hello from ' + version);
}
if (suite)
  for (const check of conformance.componentResource({ resource: service })) await check.run();
`;

/**
 * @param {typeof sdk | typeof kit} api
 * @param {string} author
 * @param {string} version
 */
async function release(api, author, version) {
  await mkdir(author, { recursive: true });
  await writeFile(join(author, 'index.mjs'), entry(version));
  await writeFile(join(author, 'NOTICE'), 'notice');
  await writeFile(join(author, 'components.mjs'), declaration(version));
  const loaded = await api.components.load({ cwd: author, file: 'components.mjs' });
  const options = { cwd: author, components: loaded };
  await api.components.lock(options);
  await api.components.build(options);
  const [packed] = await api.components.pack(options);
  assert.ok(packed);
  return packed;
}

/** @param {Map<string, string>} assets */
async function serve(assets) {
  const server = createServer((request, response) => {
    readFile(assets.get(basename(request.url ?? '')) ?? '').then(
      (bytes) => response.end(bytes),
      () => response.writeHead(404).end(),
    );
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const stop = () => {
    server.closeAllConnections();
    return new Promise((done) => server.close(done));
  };
  return { base: `http://127.0.0.1:${address.port}`, stop };
}

for (const [from, api] of Object.entries({ 'tinfra/project': sdk, '@tinfra/kit': kit })) {
  const root = join(process.cwd(), `service-${runtime}-${from.replace(/\W/g, '')}`);
  const consumer = join(root, 'consumer');
  const previous = await release(api, join(root, '1.0.0'), '1.0.0');
  const next = await release(api, join(root, '1.1.0'), '1.1.0');
  const assets = new Map([previous, next].map(({ archive }) => [basename(archive), archive]));
  const server = await serve(assets);

  await mkdir(consumer, { recursive: true });
  await writeFile(join(consumer, 'package.json'), '{"type":"module"}');
  await writeFile(join(consumer, 'project.mjs'), project(server.base));
  await writeFile(join(consumer, 'tinfra.config.ts'), "export { default } from './project.mjs';\n");
  await writeFile(join(consumer, 'use.mjs'), use(from));
  /** A new process each time, as a consumer whose dependency moved to another version. */
  const start = async (
    /** @type {Awaited<ReturnType<typeof sdk.components.pack>>[number]} */ packed,
    /** @type {string[]} */ args,
    offline = false,
  ) => {
    await writeFile(join(consumer, 'component.json'), await readFile(packed.descriptor));
    await run(process.execPath, ['use.mjs', ...args], {
      cwd: consumer,
      env: {
        ...process.env,
        TINFRA_CACHE_DIR: join(root, 'cache'),
        ...(offline ? { TINFRA_OFFLINE: '1' } : {}),
      },
    });
  };
  try {
    await start(previous, ['1.0.0', 'false']);
    await start(next, ['1.1.0', 'false']);
  } finally {
    await server.stop();
  }
  await start(previous, ['1.0.0', 'true', 'conformance'], true);
}
