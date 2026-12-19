import { $ } from 'bun';
import { join } from 'node:path';

const packages = ['tinfra', 'cli', 'kit', 'workspaces'];

/** Creates a private (0700) directory under the system temp directory; `mkdir` without `-p` refuses an existing one. */
export async function createTempDirectory(prefix: string): Promise<string> {
  const directory = join(Bun.env.TMPDIR ?? '/tmp', `${prefix}${crypto.randomUUID()}`);
  await $`mkdir ${directory}`.quiet();
  await $`chmod 700 ${directory}`.quiet();
  return directory;
}

export async function copyCaseFiles(casePath: string, target: string): Promise<void> {
  const destinations = new Set<string>();
  // Regular files only: a glob skips symlinks, like `Dirent.isFile()`.
  const entries = await Array.fromAsync(new Bun.Glob('*').scan({ cwd: casePath, dot: true }));
  for (const entry of entries.toSorted()) {
    const name = entry.endsWith('.ts.txt') ? entry.slice(0, -4) : entry;
    if (name !== 'case.json' && !name.endsWith('.ts') && !name.endsWith('.go')) continue;
    if (destinations.has(name)) throw new Error('Duplicate staged case file');
    destinations.add(name);
    await Bun.write(join(target, name), Bun.file(join(casePath, entry)));
  }
}

export async function stage(root: string, destination: string, casePath: string): Promise<void> {
  await $`mkdir -p ${destination}`.quiet();
  for (const file of ['package.json', 'bun.lock', 'bunfig.toml'])
    await Bun.write(join(destination, file), Bun.file(join(root, file)));
  await $`cp -r ${join(root, 'patches')} ${join(destination, 'patches')}`.quiet();
  for (const name of packages) {
    const source = join(root, 'packages', name);
    const target = join(destination, 'packages', name);
    await $`mkdir -p ${target}`.quiet();
    await Bun.write(join(target, 'package.json'), Bun.file(join(source, 'package.json')));
    // `cp -r` keeps symlinks as links.
    await $`cp -r ${join(source, 'dist')} ${join(target, 'dist')}`.quiet();
  }
  const target = join(destination, 'case');
  await $`mkdir -p ${target}`.quiet();
  await copyCaseFiles(casePath, target);
  const config = {
    compilerOptions: {
      strict: true,
      noEmit: true,
      skipLibCheck: false,
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      types: ['node'],
    },
    include: ['./*.ts', './.tinfra/**/*.ts'],
    exclude: ['./repo'],
  };
  await Bun.write(join(target, 'tsconfig.json'), JSON.stringify(config));
}

export function dirty(root: string): boolean | null {
  const result = Bun.spawnSync(
    ['git', '-C', root, 'status', '--porcelain', '--untracked-files=normal'],
    {
      env: {
        PATH: Bun.env.PATH ?? '/usr/bin:/bin',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        HOME: '/tmp',
      },
    },
  );
  return result.exitCode === 0 ? result.stdout.length > 0 : null;
}

export function revision(root: string): string {
  const result = Bun.spawnSync(['git', '-C', root, 'rev-parse', '--verify', 'HEAD'], {
    env: {
      PATH: Bun.env.PATH ?? '/usr/bin:/bin',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      HOME: '/tmp',
    },
  });
  const value = result.stdout.toString().trim();
  return result.exitCode === 0 && value && /^[a-f0-9]{40}$/.test(value) ? value : 'unavailable';
}

export async function createReport(root: string, id: string) {
  const resultDirectory = join(
    root,
    'build',
    'external-results',
    id,
    `${Date.now()}-${crypto.randomUUID()}`,
  );
  await $`mkdir -p ${resultDirectory}`.quiet();
  const toolchain = {
    bun: '1.5.0',
    bunImage: 'oven/bun:1.5.0',
    node: '24.21.0',
    image: 'node:24.21.0-bookworm',
    docker: 'unix socket',
    ...(id === 'externalFiber' || id === 'externalGin' || id === 'externalGrpcHealth'
      ? { go: '1.26.0', goImage: 'golang:1.26.0-bookworm' }
      : {}),
  };
  const result: Record<string, unknown> = {
    case: id,
    status: 'failed',
    phase: 'case',
    tinfraRevision: revision(root),
    tinfraDirty: dirty(root),
    toolchain,
    artifacts: {},
  };
  const save = async (): Promise<void> => {
    await Bun.write(join(resultDirectory, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  };
  const phase = async (name: string): Promise<void> => {
    result.phase = name;
    await save();
  };
  return { resultDirectory, result, save, phase };
}
