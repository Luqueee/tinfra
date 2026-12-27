import { createTempDirectory, exec } from '../process';
import { $ } from 'bun';
import { join, resolve } from 'node:path';
import { goAnalyzerDistribution } from '../workspaces';

const root = resolve(import.meta.dir, '../../../..');
const output = process.argv[2];
if (!output) throw new Error('Usage: bun run pack:go-analyzers <output-directory>');
const directory = resolve(output);
await $`mkdir -p ${directory}`.quiet();
const { version, targets } = await goAnalyzerDistribution(root);
const analyzer = join(root, 'packages/tinfra/analyzer');
const goEnv = { ...Bun.env, GOTOOLCHAIN: 'local', GOFLAGS: '', GOWORK: 'off' };
const goRoot = exec('go', ['env', 'GOROOT'], { env: goEnv }).trim();

async function copyNotices(source: string, destination: string): Promise<void> {
  await $`mkdir -p ${destination}`.quiet();
  if (!(await Bun.file(join(source, 'LICENSE')).exists()))
    throw new Error(`Missing license in ${source}`);
  for (const file of ['LICENSE', 'PATENTS', 'NOTICE']) {
    const noticeFile = Bun.file(join(source, file));
    if (await noticeFile.exists()) await Bun.write(join(destination, file), noticeFile);
  }
}

async function copyBinaryNotices(binary: string, notices: string): Promise<void> {
  await copyNotices(goRoot, join(notices, 'go'));
  const buildInfo = exec('go', ['version', '-m', binary], { env: goEnv });
  for (const line of buildInfo.split('\n')) {
    const [kind, name, embeddedVersion] = line.trim().split(/\s+/);
    if (kind !== 'dep') continue;
    if (!name || !embeddedVersion) throw new Error(`Invalid module metadata: ${line}`);
    const [moduleVersion, dir] = exec('go', ['list', '-m', '-f', '{{.Version}}\n{{.Dir}}', name], {
      cwd: analyzer,
      env: goEnv,
    })
      .trim()
      .split('\n');
    if (moduleVersion !== embeddedVersion || !dir)
      throw new Error(`Cannot locate embedded module ${name}@${embeddedVersion}`);
    await copyNotices(dir, join(notices, `${name}@${embeddedVersion}`));
  }
}

const temporary = await createTempDirectory('tinfra-go-pack-');
try {
  for (const { os, cpu, goarch } of targets) {
    const name = `discovery-go-${os}-${cpu}`;
    const packageDir = join(temporary, name);
    await $`mkdir -p ${join(packageDir, 'bin')}`.quiet();
    const binary = join(packageDir, 'bin/tinfra-go-discovery');
    exec('go', ['build', '-mod=readonly', '-trimpath', '-o', binary, './cmd/tinfra-go-discovery'], {
      cwd: analyzer,
      env: {
        ...goEnv,
        GOOS: os,
        GOARCH: goarch,
        CGO_ENABLED: '0',
      },
      stdio: 'inherit',
    });
    await $`chmod 755 ${binary}`.quiet();
    await Bun.write(join(packageDir, 'LICENSE'), Bun.file(join(root, 'LICENSE')));
    await copyBinaryNotices(binary, join(packageDir, 'licenses'));
    await Bun.write(
      join(packageDir, 'package.json'),
      JSON.stringify(
        {
          name: `@tinfra/${name}`,
          version,
          description: `Tinfra Go analyzer for ${os} ${cpu}.`,
          license: 'MIT',
          homepage: 'https://luqueee.dev/docs/tinfra/',
          repository: {
            type: 'git',
            url: 'git+https://github.com/Luqueee/tinfra.git',
            directory: 'tooling/distribution',
          },
          os: [os],
          cpu: [cpu],
          files: ['bin', 'licenses'],
          exports: { './bin/tinfra-go-discovery': './bin/tinfra-go-discovery' },
        },
        null,
        2,
      ),
    );
    exec(
      'bun',
      ['pm', 'pack', '--filename', join(directory, `${name}-${version}.tgz`), '--ignore-scripts'],
      { cwd: packageDir, stdio: 'inherit' },
    );
  }
} finally {
  await $`rm -rf ${temporary}`.quiet();
}
