/**
 * What the published packages cost a consumer: their packed size, and what installing and
 * importing them does. A component is downloaded only when it is asked for.
 */
import { $ } from 'bun';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDirectory, exec } from '../process';
import type { DistributionPackage } from '../workspaces';

/** Largest tarball of each package in bytes; beside it, the size measured when it was set. */
const sizeLimits: Readonly<Record<string, number>> = {
  tinfra: 3_750_000, // 3,396,202, with the Go analyzer
  '@tinfra/cli': 20_000, // 16,644
  '@tinfra/kit': 22_000, // 17,690
  '@tinfra/workspaces': 15_000, // 11,923
};

export function checkSizes(
  archives: readonly { readonly name: string; readonly path: string }[],
): void {
  for (const { name, path } of archives) {
    const { size } = Bun.file(path);
    const limit = sizeLimits[name] ?? 0;
    if (size > limit)
      throw new Error(
        `${name} packs to ${size} bytes, over its limit of ${limit}; components belong in a component release, not in an npm package`,
      );
  }
}

async function checkNoInstallScript(directory: string, name: string): Promise<void> {
  const installed = join(directory, 'node_modules', name);
  const manifest: unknown = await Bun.file(join(installed, 'package.json')).json();
  const scripts: unknown = Object(manifest).scripts;
  const declared = ['preinstall', 'install', 'postinstall'].filter((key) => key in Object(scripts));
  // npm compiles a package that has a binding.gyp even without a script.
  if (declared.length > 0 || existsSync(join(installed, 'binding.gyp')))
    throw new Error(`${name} runs a script when it is installed`);
}

/** Imports every public entry with an empty home and component cache, which must stay empty. */
async function importEntries(directory: string, entries: readonly string[]): Promise<void> {
  const home = join(directory, 'home');
  const componentCache = join(directory, 'component-cache');
  await $`mkdir ${home} ${componentCache}`.quiet();
  const env = {
    ...Bun.env,
    HOME: home,
    XDG_CACHE_HOME: '',
    TINFRA_CACHE_DIR: componentCache,
    TINFRA_OFFLINE: '1',
    // Bun caches large transpiled files below HOME; that is not a write of the packages.
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
  };
  // The binaries themselves: a version manager's shim would need the real HOME.
  const node = exec('node', ['-p', 'process.execPath']).trim();
  for (const [runtime, command] of [
    ['node', node],
    ['bun', process.execPath],
  ] as const) {
    // `bun:test` does not load under Node.
    const loadable = entries.filter((entry) => runtime === 'bun' || entry !== 'tinfra/bun-test');
    const script = `imports-${runtime}.mjs`;
    await Bun.write(
      join(directory, script),
      loadable.map((entry) => `import '${entry}';\n`).join(''),
    );
    exec(command, [script], { cwd: directory, env, stdio: 'inherit' });
  }
  const written = [...(await readdir(home)), ...(await readdir(componentCache))];
  if (written.length > 0)
    throw new Error(`Importing the packages wrote ${written.join(', ')} to an empty home or cache`);
}

/**
 * Installs the same dependencies again without the network, in a directory of its own, and
 * checks that the packages run nothing on install or import. npm's cache must already hold them.
 */
export async function checkOfflineImport(
  packages: readonly DistributionPackage[],
  dependencies: readonly string[],
): Promise<void> {
  const directory = await createTempDirectory('tinfra-offline-');
  try {
    await Bun.write(
      join(directory, 'package.json'),
      JSON.stringify({ private: true, type: 'module' }),
    );
    exec(
      'npm',
      ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...dependencies],
      { cwd: directory, stdio: 'inherit' },
    );
    for (const { name } of packages) await checkNoInstallScript(directory, name);
    const entries = packages.flatMap((item) =>
      item.entries.map((entry) => item.name + entry.name.slice(1)),
    );
    await importEntries(directory, entries);
  } finally {
    await $`rm -rf ${directory}`.quiet();
  }
}
