import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { artifacts, generateClient, importers } from 'tinfra/codegen';

const fixture = new URL('./app/', import.meta.url);
const helper = new URL('../../../../packages/tinfra/analyzer/', import.meta.url);
const workspace = new URL('../../../../packages/tinfra/', import.meta.url);
const tsc = fileURLToPath(new URL('../../../../node_modules/typescript/bin/tsc', import.meta.url));
const operations = [
  { id: 'strict', path: '/api/strict' },
  { id: 'relaxed', path: '/api/relaxed' },
];

function buildGo(cwd: URL, directory: string, name: string, target = '.'): string {
  const executable = join(directory, process.platform === 'win32' ? `${name}.exe` : name);
  execFileSync('go', ['build', '-mod=readonly', '-o', executable, target], {
    cwd,
    stdio: 'inherit',
    timeout: 45_000,
  });
  return executable;
}

async function importFiber(analyzer: string) {
  const { contract } = await importers.fiber.load({
    root: fileURLToPath(fixture),
    analyzer,
    operations,
  });
  return contract;
}

async function ready(server: ChildProcess): Promise<string> {
  if (!server.stdout) throw new Error('Fiber fixture stdout is unavailable');
  const result: unknown = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) });
  if (!Array.isArray(result) || !Buffer.isBuffer(result[0]))
    throw new Error('No Fiber readiness line');
  const address = /^TINFRA_READY (http:\/\/127\.0\.0\.1:\d+)\r?\n/.exec(result[0].toString())?.[1];
  if (!address) throw new Error('Invalid Fiber readiness line');
  return address;
}

function operationImport(directory: string, id: string): string {
  const files = readdirSync(directory, { recursive: true, encoding: 'utf8' });
  const path = files.find((item) => item.endsWith(`${sep}${id}.ts`));
  if (!path) throw new Error(`Missing generated operation ${id}`);
  return `./${path.slice(0, -3).replaceAll(sep, '/')}`;
}

function consumerSource(directory: string, baseUrl: string): string {
  const strict = operationImport(directory, 'strict');
  const relaxed = operationImport(directory, 'relaxed');
  return `
import assert from 'node:assert/strict';
import { HttpValidationError } from 'tinfra/protocols';
import { createClient as strictClient } from ${JSON.stringify(strict)};
import { createClient as relaxedClient } from ${JSON.stringify(relaxed)};

const baseUrl = ${JSON.stringify(baseUrl)};
const { strict } = strictClient({ baseUrl });
const { relaxed } = relaxedClient({ baseUrl });
type Assert<T extends true> = T;
type Strict = Parameters<typeof strict>[0];
type EmailRequired = Assert<{ body: {} } extends Strict ? false : true>;
type EmailMustBeString = Assert<{ body: { email: 123 } } extends Strict ? false : true>;

const accepted = await strict({ body: { email: 'alex@example.com' } });
const email: string = accepted.email;
assert.equal(email, 'alex@example.com');
assert.deepEqual(await relaxed({ body: {} }), { email: '' });
assert.deepEqual(await relaxed({ body: { email: '' } }), { email: '' });
assert.deepEqual(await relaxed({ body: { email: null } }), { email: '' });
await assert.rejects(() => strict({ body: { email: '' } }), HttpValidationError);

const rejected = await fetch(baseUrl + '/api/strict', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
});
assert.equal(rejected.status, 422);
assert.deepEqual(await rejected.json(), { error: 'email_required' });
`;
}

function runConsumer(directory: string, baseUrl: string): void {
  const source = join(directory, 'consumer.ts');
  const bundle = join(directory, 'consumer.mjs');
  writeFileSync(source, consumerSource(directory, baseUrl));
  execFileSync(
    'node',
    [
      tsc,
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--target',
      'esnext',
      '--types',
      'node',
      source,
    ],
    { stdio: 'inherit', timeout: 10_000 },
  );
  execFileSync(
    'bun',
    ['build', source, '--target=node', '--packages=external', '--outfile', bundle],
    {
      stdio: 'inherit',
      timeout: 10_000,
    },
  );
  execFileSync(process.execPath, [bundle], { stdio: 'inherit', timeout: 5000 });
}

async function stop(server: ChildProcess | undefined): Promise<void> {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit', { signal: AbortSignal.timeout(5000) });
  server.kill();
  await exited;
}

it('generates distinct requests for Fiber handlers sharing the same Go struct', async () => {
  const directory = mkdtempSync(fileURLToPath(new URL('.fiber-client-', workspace)));
  let server: ChildProcess | undefined;
  try {
    const analyzer = buildGo(helper, directory, 'analyzer', './cmd/tinfra-go-discovery');
    const contract = await importFiber(analyzer);
    expect(
      contract.operations.map(({ responses }) => responses.map(({ status }) => status)),
    ).toEqual([
      [400, 422, 200],
      [400, 200],
    ]);
    const { files } = await generateClient(contract);
    await artifacts.write(
      { files, generator: 'shared-request', dependencies: {}, sources: contract.sources },
      directory,
    );
    const app = buildGo(fixture, directory, 'server');
    server = spawn(app, { stdio: ['ignore', 'pipe', 'inherit'] });
    runConsumer(directory, await ready(server));
  } finally {
    try {
      await stop(server);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}, 125_000);
