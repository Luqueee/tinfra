/**
 * Installs a tinfra tarball into an independent consumer, in directories with spaces and non-ASCII
 * names, and runs Gin discovery with its packaged analyzer under Node and Bun. Needs Go on PATH.
 *
 * Usage: smoke.ts [tinfra.tgz [go-bin-dir...]]. Without a tarball it builds, packs and verifies one
 * first, which needs a Go toolchain able to build the analyzer; with one it also runs on Windows.
 * With Go `bin` directories, the consumers run once for each, with that Go first on PATH.
 */
import { $ } from 'bun';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { exec } from '../../process';

const root = resolve(import.meta.dir, '../../../../..');
const fixtures = join(root, 'packages/tinfra/analyzer/test/gin/testdata');

/** A Gin application that needs no module download: Gin is replaced by the analyzer's stand-in. */
async function writeApp(app: string, main: string): Promise<void> {
  await mkdir(join(app, 'gin'), { recursive: true });
  await writeFile(
    join(app, 'go.mod'),
    'module example.test/app\n\ngo 1.25\n\nrequire github.com/gin-gonic/gin v0.0.0\n\nreplace github.com/gin-gonic/gin => ./gin\n',
  );
  for (const name of ['go.mod', 'gin.go'])
    await copyFile(join(fixtures, 'gin', name), join(app, 'gin', name));
  await writeFile(join(app, 'main.go'), main);
}

/** `env` with the Go of `bin` first. */
function withGo(env: Record<string, string | undefined>, bin: string) {
  // Windows spells it `Path`: keep one spelling. An inherited GOROOT belongs to another Go.
  const rest = Object.entries(env).filter(
    ([name]) => !['PATH', 'GOROOT'].includes(name.toUpperCase()),
  );
  return { ...Object.fromEntries(rest), PATH: `${resolve(bin)}${delimiter}${Bun.env.PATH}` };
}

const temp = await mkdtemp(join(tmpdir(), 'tinfra go wasm ü '));
try {
  const archive = join(temp, 'tinfra.tgz');
  const [given, ...goBins] = process.argv.slice(2);
  if (given) await copyFile(resolve(given), archive);
  else {
    exec('bun', ['run', 'build'], { cwd: root, stdio: 'inherit' });
    exec('bun', ['pm', 'pack', '--filename', archive, '--ignore-scripts'], {
      cwd: join(root, 'packages/tinfra'),
      stdio: 'inherit',
    });
    exec('bash', [join(import.meta.dir, '../verify-analyzer.sh'), archive], { stdio: 'inherit' });
  }
  await writeFile(join(temp, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  // Bun's shell also runs the `npm.cmd` of Windows.
  await $`npm install --no-audit --no-fund ./tinfra.tgz`.cwd(temp);
  const archiveText = await readFile(join(fixtures, 'basic.txtar'), 'utf8');
  const main = archiveText.split(/-- main\.go --\r?\n/)[1]?.split('-- want.json --')[0];
  if (!main) throw new Error('basic.txtar has no main.go');
  const app = join(temp, 'gin app 日本');
  const broken = join(temp, 'broken app');
  await writeApp(app, main);
  await writeApp(broken, `${main}\nvar _ = undefinedHandler\n`);
  await copyFile(join(root, 'tests/distribution/consumer-go-wasm.mjs'), join(temp, 'consumer.mjs'));
  // Discovery uses the bundled analyzer: offline, with no component cache, and creating none.
  const componentCache = join(temp, 'component-cache');
  const versions = new Set<string>();
  for (const bin of goBins.length > 0 ? goBins : [undefined]) {
    const offline = {
      ...Bun.env,
      GOPROXY: 'off',
      GOTOOLCHAIN: 'local',
      TINFRA_OFFLINE: '1',
      TINFRA_CACHE_DIR: componentCache,
    };
    const env = bin ? withGo(offline, bin) : offline;
    const version = exec('go', ['version'], { cwd: temp, env }).trim();
    console.log(version);
    // A wrong directory falls back to the Go on PATH, which would test one Go twice.
    if (versions.has(version)) throw new Error(`Two Go directories give ${version}`);
    versions.add(version);
    for (const runtime of ['node', 'bun'])
      exec(runtime, ['consumer.mjs', app, broken], { cwd: temp, env, stdio: 'inherit' });
  }
  if (existsSync(componentCache)) throw new Error('Go discovery created a component cache');
} finally {
  await rm(temp, { recursive: true, force: true });
}
