import { join } from 'node:path';
import { docker, execute } from './docker';

/** Copies the non-test Go sources, skipping `test` and `testdata` directories. */
async function copySources(source: string, dest: string): Promise<void> {
  const files = new Bun.Glob('**/*.go').scan({ cwd: source, dot: true });
  for await (const file of files) {
    const directories = file.split('/').slice(0, -1);
    if (file.endsWith('_test.go') || directories.some((d) => d === 'test' || d === 'testdata'))
      continue;
    await Bun.write(join(dest, file), Bun.file(join(source, file)));
  }
}

function goCache(): string {
  const env = Bun.spawnSync(['go', 'env', 'GOMODCACHE'], {
    env: {
      PATH: Bun.env.PATH ?? '/usr/bin:/bin',
      HOME: Bun.env.HOME ?? '/tmp',
      GOTOOLCHAIN: 'local',
    },
  });
  const cache = env.stdout.toString().trim();
  if (env.exitCode !== 0 || !cache) throw new Error('Go module cache is unavailable');
  return cache;
}

function stageGoToolchain(destination: string): void {
  const source = docker([
    'create',
    '--network',
    'none',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '32',
    '--memory',
    '128m',
    'golang:1.26.0-bookworm',
  ]).trim();
  try {
    docker(['cp', `${source}:/usr/local/go`, join(destination, 'go')], 300_000);
  } finally {
    docker(['rm', '-f', source], 15_000);
  }
}

/** Prepara el compilador fijado y únicamente módulos presentes en el lock del analizador. */
export async function stageGo(root: string, destination: string): Promise<void> {
  const cache = goCache();
  stageGoToolchain(destination);

  const analyzer = join(root, 'packages/tinfra/analyzer');
  const target = join(destination, 'analyzer');
  for (const file of ['go.mod', 'go.sum'])
    await Bun.write(join(target, file), Bun.file(join(analyzer, file)));
  for (const dir of ['cmd', 'internal']) await copySources(join(analyzer, dir), join(target, dir));

  await stageGoProxy(cache, destination, [join(analyzer, 'go.sum')]);
}

async function stageEntry(cache: string, destination: string, line: string): Promise<void> {
  const match = /^(\S+) (v[^\s/]+)(\/go\.mod)? h1:[A-Za-z0-9+/=]+$/.exec(line);
  if (!match) throw new Error('Invalid Go checksum lock');
  const [, module, version, mod] = match;
  if (
    !module ||
    !version ||
    !/^[A-Za-z0-9._~+/-]+$/.test(module) ||
    module.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error('Invalid Go module in checksum lock');
  const escaped = module.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);
  const prefix = join(escaped, '@v', version);
  for (const extension of mod ? ['mod'] : ['zip', 'info']) {
    const source = join(cache, 'cache/download', `${prefix}.${extension}`);
    const file = Bun.file(source);
    if (!(await file.exists())) continue;
    await Bun.write(join(destination, 'go-proxy', `${prefix}.${extension}`), file);
  }
}

/** Copia solo entradas del proxy cubiertas por los archivos go.sum. */
export async function stageGoProxy(
  cache: string,
  destination: string,
  sums: readonly string[],
): Promise<void> {
  for (const sum of sums)
    for (const line of (await Bun.file(sum).text()).trim().split('\n'))
      await stageEntry(cache, destination, line);
}

export async function testGrpcHealth(
  container: string,
  phase: (name: string) => Promise<void>,
  generate: () => Promise<void>,
): Promise<void> {
  await phase('go-service-build');
  execute(
    container,
    '/work/case/repo',
    ['go', 'build', '-mod=readonly', '-o', '/work/bin/external-service', '/work/case/health.go'],
    300_000,
  );
  await phase('descriptor');
  execute(container, '/work/case', ['/work/bin/external-service', 'descriptor']);
  await generate();
  execute(container, '/work/case', ['mkdir', '-p', 'node_modules']);
  execute(container, '/work/case', [
    'ln',
    '-s',
    '/work/packages/tinfra/node_modules/@bufbuild',
    'node_modules/@bufbuild',
  ]);
  await phase('typecheck');
  execute(container, '/work/case', [
    'bun',
    '/work/node_modules/typescript/bin/tsc',
    '--project',
    'tsconfig.json',
  ]);
  await phase('test');
  execute(container, '/work/case', ['bun', 'external-grpc-health.test.ts'], 120_000);
}
