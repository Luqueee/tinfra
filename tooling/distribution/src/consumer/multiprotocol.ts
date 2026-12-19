import { $ } from 'bun';
import { createTempDirectory, exec } from '../process';
import { join, resolve } from 'node:path';
import { Effect } from 'effect';
import { goAnalyzerDistribution } from '../workspaces';

const root = resolve(import.meta.dir, '../../../..');
const output = resolve(process.argv[2] ?? '');
const { version } = await goAnalyzerDistribution(root);
const packedFiles = {
  tinfra: `file:${join(output, `tinfra-${version}.tgz`)}`,
};
function localArchive(entry: unknown, path: string, consumer: string, local: Set<string>): string {
  if (typeof entry !== 'object' || entry === null || !('resolved' in entry))
    throw new Error(`Non-local Tinfra package in npm lock: ${path}`);
  const resolved: unknown = entry.resolved;
  if (
    typeof resolved !== 'string' ||
    !resolved.startsWith('file:') ||
    !local.has(resolve(consumer, resolved.slice(5)))
  )
    throw new Error(`Non-local Tinfra package in npm lock: ${path} ${String(resolved)}`);
  return resolve(consumer, resolved.slice(5));
}

function npmEntries(lock: string): [string, unknown][] {
  const parsed: unknown = JSON.parse(lock);
  if (typeof parsed !== 'object' || parsed === null || !('packages' in parsed))
    throw new Error('Invalid npm lock');
  const lockPackages = parsed.packages;
  if (typeof lockPackages !== 'object' || lockPackages === null)
    throw new Error('Invalid npm lock');
  return Object.entries(lockPackages);
}

function checkNpmLock(lock: string, consumer: string, archives: Record<string, string>): void {
  const entries = npmEntries(lock);
  const local = new Set(
    Object.values(archives).map((archive) => resolve(consumer, archive.slice(5))),
  );
  const installed = new Set<string>();
  for (const [path, entry] of entries) {
    if (
      path !== 'node_modules/tinfra' &&
      !path.endsWith('/node_modules/tinfra') &&
      !path.includes('node_modules/@tinfra/')
    )
      continue;
    installed.add(localArchive(entry, path, consumer, local));
  }
  if (installed.size !== local.size) throw new Error('Missing local Tinfra package in npm lock');
}

function checkPnpmLock(lock: string, archives: Record<string, string>): void {
  for (const archive of Object.values(archives)) {
    if (!lock.includes(archive)) throw new Error(`Missing local archive in pnpm lock: ${archive}`);
  }
  if (/(?:^|\n)\s*['"]?(?:@tinfra\/[^@\s]+|tinfra)@\d/m.test(lock))
    throw new Error('Registry Tinfra package in pnpm lock');
}

type Manager = 'npm' | 'pnpm' | 'bun';
function checkBunLock(lock: string, archives: Record<string, string>): void {
  for (const archive of Object.values(archives)) {
    if (!lock.includes(archive)) throw new Error(`Missing local archive in Bun lock: ${archive}`);
  }
}
async function prepareConsumer(
  consumer: string,
  manager: Manager,
  archives: Record<string, string>,
) {
  await $`mkdir ${consumer}`.quiet();
  const manifest = {
    private: true,
    type: 'module',
    ...(manager === 'bun' ? { overrides: archives } : {}),
    dependencies: { ...archives },
  };
  await Bun.write(join(consumer, 'package.json'), JSON.stringify(manifest));
  if (manager === 'pnpm') {
    await Bun.write(
      join(consumer, 'pnpm-workspace.yaml'),
      `overrides:\n${Object.entries(archives)
        .map(([name, archive]) => `  ${JSON.stringify(name)}: ${JSON.stringify(archive)}\n`)
        .join('')}`,
    );
  }
  return manifest;
}

async function verifyBundledSdks(
  consumer: string,
  manager: Manager,
  env: NodeJS.ProcessEnv,
  conflicting: boolean,
): Promise<void> {
  exec(
    'node',
    [
      '--experimental-import-meta-resolve',
      'bundled-sdks.mjs',
      ...(conflicting ? ['--conflicting-tooling'] : []),
    ],
    { cwd: consumer, env, stdio: 'inherit' },
  );
  const browserCache = join(consumer, 'browser-cache');
  const cached = (await Bun.file(browserCache)
    .stat()
    .then(
      () => true,
      () => false,
    ))
    ? await Array.fromAsync(
        new Bun.Glob('**/*').scan({ cwd: browserCache, onlyFiles: false, dot: true }),
      )
    : [];
  if (cached.length)
    throw new Error(`${manager}: browser cache populated during install or import`);
}

async function runMultiprotocol(consumer: string): Promise<void> {
  for (const name of ['multiprotocol-consumer.mjs', 'multiprotocol-server.mjs'])
    await Bun.write(
      join(consumer, name),
      Bun.file(join(root, 'packages/tinfra/test/protocols/clients/rpc/client', name)),
    );
  await Bun.write(
    join(consumer, 'complete.pb'),
    Bun.file(join(root, 'packages/tinfra/test/sources/compiler/fixtures/descriptors/complete.pb')),
  );
  exec('node', ['multiprotocol-consumer.mjs'], { cwd: consumer, stdio: 'inherit' });
}

async function runConsumer(
  temp: string,
  manager: Manager,
  archives: Record<string, string>,
): Promise<void> {
  const consumer = join(temp, manager);
  const manifest = await prepareConsumer(consumer, manager, archives);
  const writeManifest = () => Bun.write(join(consumer, 'package.json'), JSON.stringify(manifest));
  const browserCache = join(consumer, 'browser-cache');
  const env: NodeJS.ProcessEnv = {
    ...Bun.env,
    PLAYWRIGHT_BROWSERS_PATH: join(browserCache, 'playwright'),
    PUPPETEER_CACHE_DIR: join(browserCache, 'puppeteer'),
    XDG_CACHE_HOME: join(consumer, 'cache'),
    HOME: consumer,
  };
  delete env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD;
  delete env.PUPPETEER_SKIP_DOWNLOAD;
  const installArgs = {
    npm: ['install', '--no-audit', '--no-fund'],
    // This temporary consumer rewrites its manifest to exercise conflicting dependencies.
    pnpm: ['install', '--no-frozen-lockfile'],
    bun: ['install'],
  }[manager];
  const install = () => exec(manager, installArgs, { cwd: consumer, env, stdio: 'inherit' });
  install();
  const lockName = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', bun: 'bun.lock' }[manager];
  const lock = await Bun.file(join(consumer, lockName)).text();
  if (manager === 'npm') checkNpmLock(lock, consumer, archives);
  else if (manager === 'pnpm') checkPnpmLock(lock, archives);
  else checkBunLock(lock, archives);
  await Bun.write(
    join(consumer, 'bundled-sdks.mjs'),
    Bun.file(join(root, 'tests/distribution/bundled-sdks.mjs')),
  );
  await verifyBundledSdks(consumer, manager, env, false);
  Object.assign(manifest.dependencies, { vite: '7.3.1', typescript: '5.9.3' });
  await writeManifest();
  install();
  await verifyBundledSdks(consumer, manager, env, true);
  Object.assign(manifest.dependencies, {
    '@bufbuild/protobuf': '2.10.2',
    '@grpc/grpc-js': '1.14.3',
    effect: '4.2.0',
  });
  await writeManifest();
  install();
  await runMultiprotocol(consumer);
}

await Effect.runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      const temp = yield* Effect.acquireRelease(
        Effect.promise(() => createTempDirectory('tinfra-multiprotocol-')),
        (path) => Effect.promise(() => $`rm -rf ${path}`.quiet()),
      );
      for (const manager of ['npm', 'pnpm', 'bun'] as const)
        yield* Effect.promise(() => runConsumer(temp, manager, packedFiles));
    }),
  ),
);
