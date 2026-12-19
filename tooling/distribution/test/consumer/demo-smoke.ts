import { $ } from 'bun';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { createTempDirectory, exec } from '../../src/process';

interface PackageManifest {
  readonly name: string;
  readonly version: string;
}

function packageManifest(source: string): PackageManifest {
  const value: unknown = JSON.parse(source);
  assert(value && typeof value === 'object' && 'name' in value && 'version' in value);
  assert(typeof value.name === 'string' && typeof value.version === 'string');
  return { ...value, name: value.name, version: value.version };
}

const output = resolve(process.argv[2] ?? '');
const version = (await Bun.file(join(output, 'VERSION')).text()).trim();
// A prerelease is installed from its tag; a stable version is the default `latest`.
const tag = version.includes('-') ? 'alpha' : 'latest';
const packages = new Map<
  string,
  {
    manifest: PackageManifest;
    file: string;
    integrity: string;
  }
>();
const archives = new Map<string, string>();
for (const file of (await Array.fromAsync(new Bun.Glob('*.tgz').scan(output))).toSorted()) {
  const archive = join(output, file);
  const manifest = packageManifest(exec('tar', ['-xOf', archive, 'package/package.json']));
  assert.equal(manifest.version, version, manifest.name);
  const integrity = new Bun.CryptoHasher('sha512')
    .update(await Bun.file(archive).bytes())
    .digest('base64');
  assert(!packages.has(manifest.name), `Duplicate package ${manifest.name}`);
  packages.set(manifest.name, { manifest, file, integrity });
  archives.set(file, archive);
}
assert(packages.has('tinfra') && packages.has('@tinfra/cli'), 'Missing demo release packages');

function registryResponse(request: Request): Response {
  const url = new URL(request.url);
  const name = decodeURIComponent(url.pathname.slice(1));
  const archive = archives.get(name);
  if (archive) return new Response(Bun.file(archive));
  const entry = packages.get(name);
  if (entry) {
    return Response.json({
      name,
      'dist-tags': { [tag]: version },
      versions: {
        [version]: {
          ...entry.manifest,
          dist: {
            tarball: `${url.origin}/${entry.file}`,
            integrity: `sha512-${entry.integrity}`,
          },
        },
      },
    });
  }
  if (name === 'tinfra' || name.startsWith('@tinfra/')) return new Response(null, { status: 404 });
  return Response.redirect(`https://registry.npmjs.org${url.pathname}${url.search}`, 302);
}

async function run(
  [bin, ...args]: readonly [string, ...string[]],
  cwd: string,
  env: Record<string, string | undefined>,
) {
  console.log(`> ${[bin, ...args].join(' ')}`);
  const child = Bun.spawn([bin, ...args], {
    cwd,
    env,
    timeout: 90_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`Command failed: ${[bin, ...args].join(' ')}\n${stderr}`);
  console.log(stdout);
  if (stderr) console.error(stderr);
  assert.match(stdout, /^(?:ok \d+ -|✔) greets over HTTP\b/m);
}

const matrix = [
  [['npx', '--yes', `tinfra@${tag}`, 'create', 'demo'], 'package-lock.json', ['npm', 'test']],
  [['pnpm', 'dlx', `tinfra@${tag}`, 'create', 'demo'], 'pnpm-lock.yaml', ['pnpm', 'test']],
  [['bunx', `tinfra@${tag}`, 'create', 'demo'], 'bun.lock', ['bun', 'run', 'test']],
] as const;
const temporary = await createTempDirectory('tinfra-alpha-demo-');
const registry = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: registryResponse });
try {
  const url = `http://127.0.0.1:${registry.port}/`;
  for (const [command, lockfile, rerun] of matrix) {
    const cwd = join(temporary, command[0]);
    const temporaryCache = join(cwd, 'tmp');
    await $`mkdir -p ${temporaryCache}`.quiet();
    const npmrc = join(cwd, '.npmrc');
    await Bun.write(npmrc, `registry=${url}\n`);
    const env = {
      ...Bun.env,
      HOME: cwd,
      TMPDIR: temporaryCache,
      XDG_CACHE_HOME: join(cwd, 'cache'),
      BUN_INSTALL_CACHE_DIR: join(cwd, 'bun-cache'),
      npm_config_registry: url,
      npm_config_userconfig: npmrc,
      npm_config_cache: join(cwd, 'npm-cache'),
      npm_config_audit: 'false',
    };
    await run(command, cwd, env);
    const demo = join(cwd, 'tinfra-demo');
    assert(await Bun.file(join(demo, lockfile)).exists(), `Missing ${lockfile}`);
    const installed = packageManifest(
      await Bun.file(join(demo, 'node_modules/tinfra/package.json')).text(),
    );
    assert.equal(installed.version, version);
    await run(rerun, demo, env);
  }
} finally {
  await registry.stop(true);
  await $`rm -rf ${temporary}`.quiet();
}
