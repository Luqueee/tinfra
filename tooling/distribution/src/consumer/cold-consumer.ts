import { $ } from 'bun';
import { createTempDirectory, exec } from '../process';
import { join, resolve } from 'node:path';
import { packageClosure } from '../workspaces';
import type { DistributionPackage } from '../workspaces';

type Archive = { readonly name: string; readonly path: string };

/** Runs under plain Node where only `tinfra` and `@tinfra/kit` are installed. */
const commandsWithoutCli = `
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import * as sdk from 'tinfra/project';
import * as kit from '@tinfra/kit';

assert.equal(existsSync('node_modules/@tinfra/cli'), false);
const secret = 'never-show-this-value';
for (const [from, api] of Object.entries({ sdk, kit })) {
  const cwd = process.cwd() + '/commands-' + from;
  await mkdir(cwd + '/app', { recursive: true });
  await writeFile(cwd + '/app/package.json', '{"name":"app","scripts":{"start":"node server.js"}}');
  await writeFile(cwd + '/app/server.js', "process.env.API_TOKEN; require('node:http').createServer().listen(process.env.PORT);");
  await writeFile(cwd + '/app/.env', 'API_TOKEN=' + secret);
  await writeFile(cwd + '/app/.env.example', 'PORT=3000');
  await writeFile(cwd + '/compose.yaml', JSON.stringify({ services: { cache: { image: 'redis:7' } } }));
  await assert.rejects(api.addProject({ cwd, path: 'app' }), { code: 'answer_required' });
  assert.equal(existsSync(cwd + '/tinfra.config.ts'), false);
  const events = [];
  const added = await api.addProject({ cwd, path: 'app', yes: true, onEvent: (event) => events.push(event) });
  assert.equal(added.wrote, true);
  const composed = await api.composeInfra({ cwd, name: 'stack', files: ['compose.yaml'], check: false });
  assert.equal(existsSync(composed), true);
  const missing = await api.doctorProjects({ cwd });
  assert.deepEqual(missing, []);
  const written = await readFile(cwd + '/tinfra.config.ts', 'utf8');
  assert.equal(JSON.stringify({ added, events, composed, missing, written }).includes(secret), false);
}
`;

/** An external component authored, then pulled, where only `tinfra` and `@tinfra/kit` are installed. */
const componentWithoutCli = `
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, join } from 'node:path';
import { conformance, defineComponent, componentSources } from 'tinfra/adapters';
import { components, cache } from '@tinfra/kit';

assert.equal(existsSync('node_modules/@tinfra/cli'), false);
await mkdir('external-component', { recursive: true });
await writeFile('external-component/index.mjs', 'export default 1;');
await writeFile('external-component/NOTICE', 'notice');
await writeFile('external-component/components.mjs', \`
import { defineComponent, componentSources } from 'tinfra/adapters';
export default defineComponent({
  id: 'external',
  source: componentSources.local(),
  manifest: { version: '1.0.0', license: 'MIT', notices: ['NOTICE'], files: ['index.mjs', 'NOTICE'], entry: 'index.mjs', runtimes: ['node'] },
});
\`);
const cwd = process.cwd() + '/external-component';
const options = { cwd, components: await components.load({ cwd, file: 'components.mjs' }) };
await components.lock(options);
const archives = [];
let packed;
for (let round = 0; round < 2; round++) {
  await components.build(options);
  await components.verify(options);
  [packed] = await components.pack(options);
  for (const check of conformance.component({ descriptor: packed.descriptor })) await check.run();
  archives.push(await readFile(packed.archive));
}
assert.ok(archives[0].equals(archives[1]));

const requests = [];
const server = createServer((request, response) => {
  requests.push(request.url);
  readFile(join(dirname(packed.archive), basename(request.url))).then(
    (bytes) => response.end(bytes),
    () => response.writeHead(404).end(),
  );
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
process.env.TINFRA_CACHE_DIR = cwd + '/cache';
const remote = defineComponent({
  id: 'external',
  source: componentSources.http('http://127.0.0.1:' + server.address().port),
  manifest: JSON.parse(await readFile(packed.descriptor, 'utf8')),
});
const [installed] = await cache.pull({ components: [remote] });
assert.equal(installed.cached, false);
assert.equal(requests.length, 1);
server.closeAllConnections();
await new Promise((resolve) => server.close(resolve));
process.env.TINFRA_OFFLINE = '1';
const [hit] = await cache.pull({ components: [remote] });
assert.equal(hit.cached, true);
assert.equal(hit.directory, installed.directory);
`;

async function checkImportGraph(graph: string): Promise<void> {
  const modules = new Set((await Bun.file(graph).text()).trim().split('\n'));
  for (const url of modules) {
    if (
      /\/node_modules\/(?:@apidevtools\/swagger-parser|@balena\/dockerignore|@bufbuild\/protoc-gen-es|@grpc\/grpc-js|@tinfra\/(?:cli|kit|workspaces)|@openclaw\/fs-safe|@puppeteer\/browsers|dockerode|testcontainers|mongodb|playwright-core|puppeteer-core|json-schema-to-typescript|typescript|vite|vitest|yaml|ioredis|mysql2|pg)(?:\/|$)/.test(
        url,
      )
    ) {
      throw new Error(`SDK or unrelated package loaded by facade: ${url}`);
    }
  }
  console.log(`Cold import graph: ${modules.size} distinct resolved modules`);
}

async function checkDeclarations(isolated: string): Promise<void> {
  const dist = join(isolated, 'node_modules', 'tinfra', 'dist');
  const files = await Array.fromAsync(new Bun.Glob('**/*.d.ts').scan({ cwd: dist, dot: true }));
  for (const file of files)
    if (/@tinfra\/discovery-/.test(await Bun.file(join(dist, file)).text()))
      throw new Error(`tinfra/dist/${file} references a discovery package`);
  console.log(`Declarations: ${files.length} files free of parser packages`);
}

function installClosure(
  cwd: string,
  packages: DistributionPackage[],
  archives: readonly Archive[],
  name: string,
): void {
  const names = new Set(packageClosure(packages, name).map((item) => item.name));
  exec(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...archives.filter((item) => names.has(item.name)).map((item) => item.path),
    ],
    { cwd, stdio: 'inherit' },
  );
}

/** Installs each companion package alone and imports it from a clean directory. */
function verifyCompanions(
  isolated: string,
  packages: DistributionPackage[],
  archives: readonly Archive[],
): void {
  installClosure(isolated, packages, archives, '@tinfra/kit');
  exec(
    'node',
    ['--input-type=module', '-e', "import { inspect } from '@tinfra/kit'; await inspect('.');"],
    { cwd: isolated, stdio: 'inherit' },
  );
  exec('node', ['--input-type=module', '-e', commandsWithoutCli], {
    cwd: isolated,
    stdio: 'inherit',
  });
  exec('node', ['--input-type=module', '-e', componentWithoutCli], {
    cwd: isolated,
    stdio: 'inherit',
  });
  // The Nestlet client is an optional peer: absent here, and only a started workspace needs it.
  installClosure(isolated, packages, archives, '@tinfra/workspaces');
  exec(
    'node',
    [
      '--input-type=module',
      '-e',
      "import { nestlet } from '@tinfra/workspaces'; const connect = nestlet({ socketPath: '/run/nestlet.sock' }).connect(); await connect.then(() => { throw new Error('connected without the client'); }, (error) => { if (!String(error?.message).includes('Missing optional dependency \"nestlet\"')) throw error; });",
    ],
    { cwd: isolated, stdio: 'inherit' },
  );
  exec(
    'node',
    [
      '--input-type=module',
      '-e',
      "import { microsandbox } from '@tinfra/workspaces'; await microsandbox().connect().then(() => { throw new Error('connected without the SDK'); }, (error) => { if (!String(error?.message).includes('Missing optional dependency \"microsandbox\"')) throw error; });",
    ],
    { cwd: isolated, stdio: 'inherit' },
  );
}

/** A third party's component service, released, upgraded and rolled back with public exports only. */
async function verifyComponentService(root: string, isolated: string): Promise<void> {
  const service = 'consumer-service.mjs';
  await Bun.write(
    join(isolated, service),
    Bun.file(resolve(root, 'tests/distribution/components', service)),
  );
  for (const runtime of ['node', 'bun'])
    exec(runtime, [service], { cwd: isolated, stdio: 'inherit' });
}

export async function verifyColdConsumers(
  root: string,
  packages: DistributionPackage[],
  archives: readonly Archive[],
): Promise<void> {
  const isolated = await createTempDirectory('tinfra-facade-');
  try {
    await Bun.write(
      join(isolated, 'package.json'),
      JSON.stringify({ private: true, type: 'module' }),
    );
    installClosure(isolated, packages, archives, 'tinfra');
    for (const name of ['cold-import', 'import-graph']) {
      exec(
        'bun',
        [
          'build',
          resolve(root, 'tests/distribution', `${name}.ts`),
          '--target=node',
          '--format=esm',
          '--packages=external',
          `--outfile=${join(isolated, `${name}.mjs`)}`,
        ],
        { cwd: root, stdio: 'inherit' },
      );
    }
    exec('node', ['cold-import.mjs'], { cwd: isolated, stdio: 'inherit' });
    const graph = join(isolated, 'import-graph.txt');
    exec('node', ['--experimental-loader', './import-graph.mjs', 'cold-import.mjs'], {
      cwd: isolated,
      env: { ...Bun.env, TINFRA_IMPORT_GRAPH: graph },
      stdio: 'inherit',
    });
    await checkImportGraph(graph);
    await checkDeclarations(isolated);
    exec(
      'node',
      ['--input-type=module', '-e', "import { manifest } from 'tinfra/project'; manifest.plan();"],
      { cwd: isolated, stdio: 'inherit' },
    );
    verifyCompanions(isolated, packages, archives);
    await verifyComponentService(root, isolated);
  } finally {
    await $`rm -rf ${isolated}`.quiet();
  }
}
