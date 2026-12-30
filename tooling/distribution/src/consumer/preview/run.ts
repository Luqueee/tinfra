/**
 * Tries the packages that CI published to pkg.pr.new for one commit in projects outside the repository:
 * `bun run test:preview`. The commit is HEAD, whose clean build proves where the packages, and the
 * CLI that runs, come from. A preview carries the version that npm already has, so a version proves nothing.
 */
import { $ } from 'bun';
import { realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createTempDirectory, exec } from '../../process';
import { distributionPackages } from '../../workspaces';
import type { DistributionPackage } from '../../workspaces';

const root = resolve(import.meta.dir, '../../../../..');
const registry = 'https://pkg.pr.new/tinfra-dev/tinfra';

/** Each project is a copy of an example; the website demos are `create demo` and three of these. */
const projects: Readonly<Record<string, readonly (readonly string[])[]>> = {
  object: [['test']],
  http: [['test']],
  'node-test': [['test', '--runner=node:test']],
  'bun-test': [['test', '--runner=bun:test']],
  containers: [['test']],
  cache: [['test']],
  compose: [['compose', 'stack', 'compose.yaml', '--output', 'generated', '--check']],
  database: [['introspect', 'db'], ['introspect', 'db', '--check'], ['test']],
  mysql: [['introspect', 'db'], ['introspect', 'db', '--check'], ['test']],
  'go-checkout': [['test', '--runner=node:test', 'checkout.test.ts', 'fixtures.test.ts']],
};

function headCommit(): string {
  const changed = exec('git', ['status', '--porcelain'], { cwd: root }).trim();
  if (changed) throw new Error(`Commit or discard these changes first:\n${changed}`);
  return exec('git', ['rev-parse', 'HEAD'], { cwd: root }).trim();
}

async function hashes(directory: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for await (const file of new Bun.Glob('**/*').scan({ cwd: directory, dot: true })) {
    // pkg.pr.new rewrites the dependencies between the packages in the manifest.
    if (file === 'package.json' || file.startsWith('node_modules/')) continue;
    const bytes = await Bun.file(join(directory, file)).bytes();
    files.set(file, new Bun.CryptoHasher('sha256').update(bytes).digest('hex'));
  }
  return files;
}

/** Compares every installed file with the same package packed from this commit. */
async function checkOrigin(item: DistributionPackage, temp: string): Promise<void> {
  const packed = join(temp, 'packed', item.name.replace('/', '-'));
  await $`mkdir -p ${packed}`.quiet();
  exec('bun', ['pm', 'pack', '--filename', `${packed}.tgz`, '--ignore-scripts'], {
    cwd: resolve(root, item.path),
  });
  exec('tar', ['-xzf', `${packed}.tgz`, '-C', packed, '--strip-components=1']);
  const expected = await hashes(packed);
  const installed = await hashes(join(temp, 'node_modules', item.name));
  const names = new Set([...expected.keys(), ...installed.keys()]);
  const different = [...names].filter((name) => expected.get(name) !== installed.get(name));
  if (different.length > 0)
    throw new Error(
      `${item.name} is not the build of this commit: ${different.slice(0, 5).join(', ')}`,
    );
  console.log(`origin ${item.name}: ${expected.size} files equal to the build of this commit`);
}

async function install(commit: string, temp: string): Promise<void> {
  // The packages name each other with a short commit; the same URL keeps a single copy of `tinfra`.
  const short = commit.slice(0, 7);
  const packages = ['tinfra', '@tinfra/cli', '@tinfra/kit', '@tinfra/workspaces'];
  await Bun.write(join(temp, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  const urls = packages.map((name) => `${registry}/${name}@${short}`);
  exec('npm', ['install', '--no-audit', '--no-fund', 'vitest@5.1.2', ...urls], { cwd: temp });
  const copies = exec('npm', ['ls', 'tinfra', '--all', '--parseable'], { cwd: temp });
  if (copies.trim().split('\n').length !== 1)
    throw new Error(`More than one tinfra is installed:\n${copies}`);
}

async function cliPath(temp: string): Promise<string> {
  const path = await realpath(join(temp, 'node_modules/.bin/tinfra-cli'));
  const inside = join(await realpath(temp), 'node_modules/@tinfra/cli/');
  if (!path.startsWith(inside)) throw new Error(`The CLI resolved outside the project: ${path}`);
  console.log(`cli ${path}`);
  return path;
}

const commit = headCommit();
exec('bun', ['run', 'build:clean'], { cwd: root, stdio: 'inherit' });
const temp = await createTempDirectory('tinfra-preview-');
try {
  await install(commit, temp);
  for (const item of await distributionPackages(root))
    if (!item.private) await checkOrigin(item, temp);
  const cli = await cliPath(temp);
  const run = (cwd: string, args: readonly string[]) =>
    exec('node', [cli, ...args], { cwd, stdio: 'inherit' });
  // Only committed files, all together: the examples share `examples/servers`.
  exec('sh', ['-c', 'git archive HEAD examples | tar -x -C "$1"', 'sh', temp], { cwd: root });
  for (const [name, commands] of Object.entries(projects)) {
    const project = join(temp, 'examples', name);
    for (const args of commands) run(project, args);
    console.log(`passed ${name}`);
  }
  // `create` would install the released version from npm. `true` installs nothing, so the demo
  // resolves the verified packages of the directory above.
  exec('node', [cli, 'create', 'demo'], {
    cwd: temp,
    stdio: 'inherit',
    env: { ...process.env, TINFRA_PACKAGE_MANAGER_EXECUTABLE: 'true' },
  });
  run(join(temp, 'tinfra-demo'), ['test', '--runner=node:test']);
  console.log(`passed create demo\nAll projects passed with the packages of ${commit}`);
} finally {
  await $`rm -rf ${temp}`.quiet();
}
