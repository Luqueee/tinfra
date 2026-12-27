import { $ } from 'bun';
import { Schema } from 'effect';
import { join } from 'node:path';
import { exec } from '../../process';
import { copyGoNotices, goBuildEnv } from './notices';

const main = './cmd/tinfra-go-discovery';
const flags = ['-mod=readonly', '-trimpath', '-buildvcs=false', '-ldflags=-s -w'];
const outputs = ['analyzer.wasm', 'wasm_exec.js', 'worker.js'] as const;

const sha256 = (data: string | Uint8Array) =>
  new Bun.CryptoHasher('sha256').update(data).digest('hex');
const fileDigest = async (path: string) => sha256(await Bun.file(path).bytes());

/** What the build writes last, to `analyzer/build/analyzer.json`. */
interface BuildRecord {
  /** Everything the outputs are made from, the toolchain and this script included. */
  readonly inputs: string;
  /** `consumer/verify-analyzer.sh` recomputes this to reject an analyzer built from other sources. */
  readonly sources: string;
  readonly go: string;
  readonly modules: readonly string[];
  readonly files: Readonly<Record<string, string>>;
}

const Stamp = Schema.Struct({
  inputs: Schema.String,
  files: Schema.Record(Schema.String, Schema.String),
});

/** The digest of a `sha256sum` listing of the analyzer's sources. */
async function sourceDigest(analyzer: string): Promise<string> {
  const found = await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: analyzer }));
  const paths = found
    .map((path) => path.replaceAll('\\', '/'))
    .filter(
      (path) =>
        !/^(?:build|test)\/|(?:^|\/)testdata\/|_test\.go$/.test(path) &&
        /\.go$|(?:^|\/)go\.(?:mod|sum)$|^wasm\/worker\.js$/.test(path),
    )
    .toSorted();
  const lines = await Promise.all(
    paths.map(async (path) => `${await fileDigest(join(analyzer, path))}  ${path}\n`),
  );
  return sha256(lines.join(''));
}

const release = (version: string) => {
  const [, major = '0', minor = '0', patch = '0'] = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(version) ?? [];
  return `${major}.${minor}.${patch}`;
};

/** The toolchain that can build the analyzer, or why none here can. */
async function toolchain(root: string, analyzer: string) {
  if (!Bun.which('go', { PATH: Bun.env.PATH ?? '' }))
    return { unavailable: 'there is no Go toolchain on PATH' };
  const env = goBuildEnv();
  // Asked outside the module, so that a toolchain too old for it still answers.
  const found: unknown = JSON.parse(
    exec('go', ['env', '-json', 'GOVERSION', 'GOROOT', 'GOWASM', 'GOEXPERIMENT'], {
      cwd: root,
      env,
    }),
  );
  const value = (name: string) =>
    typeof found === 'object' && found !== null ? String(Reflect.get(found, name) ?? '') : '';
  const version = value('GOVERSION');
  const required = /^go (\S+)$/m.exec(await Bun.file(join(analyzer, 'go.mod')).text())?.[1];
  if (!required) throw new Error('No go directive in the analyzer go.mod');
  if (Bun.semver.order(release(version), release(required)) < 0)
    return {
      unavailable: `${version || 'the Go toolchain'} is older than go.mod's go ${required}`,
    };
  return {
    version,
    wasmExec: join(value('GOROOT'), 'lib/wasm/wasm_exec.js'),
    settings: [value('GOWASM'), value('GOEXPERIMENT')],
  };
}

async function upToDate(output: string, inputs: string): Promise<boolean> {
  try {
    const record = Schema.decodeUnknownSync(Stamp)(
      await Bun.file(join(output, 'analyzer.json')).json(),
    );
    if (record.inputs !== inputs) return false;
    for (const file of outputs)
      if (record.files[file] !== (await fileDigest(join(output, file)))) return false;
    return true;
  } catch {
    // No record, an unreadable one or a missing output: build again.
    return false;
  }
}

/** Writes the outputs and licences, and returns the compiled-in modules as `path@version`. */
async function compile(analyzer: string, output: string, wasmExec: string): Promise<string[]> {
  const env = { ...goBuildEnv(), GOOS: 'js', GOARCH: 'wasm' };
  exec('go', ['build', ...flags, '-o', join(output, 'analyzer.wasm'), main], {
    cwd: analyzer,
    env,
    stdio: 'inherit',
  });
  await Bun.write(join(output, 'wasm_exec.js'), Bun.file(wasmExec));
  await Bun.write(join(output, 'worker.js'), Bun.file(join(analyzer, 'wasm/worker.js')));
  // `go version -m` cannot read WebAssembly, so the modules come from the build graph.
  const listed = exec(
    'go',
    [
      'list',
      '-mod=readonly',
      '-deps',
      '-f',
      '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}}{{end}}{{end}}',
      main,
    ],
    { cwd: analyzer, env },
  );
  const modules = [...new Set(listed.split('\n').filter(Boolean))].map((line) => {
    const [name, version] = line.split(' ');
    if (!name || !version) throw new Error(`Invalid module metadata: ${line}`);
    return { name, version };
  });
  await copyGoNotices(analyzer, modules, join(output, 'licenses'));
  return modules.map(({ name, version }) => `${name}@${version}`);
}

/**
 * Writes the WebAssembly analyzer, its `wasm_exec.js`, worker script and licences to
 * `packages/tinfra/analyzer/build`, which `embedded.json` declares as optional. Nothing is
 * recompiled while the inputs are unchanged, unless `clean`. Without a suitable Go toolchain the
 * directory is removed, with a warning: release verification rejects such a build.
 */
export async function buildGoWasm(root: string, clean: boolean): Promise<void> {
  const analyzer = join(root, 'packages/tinfra/analyzer');
  const output = join(analyzer, 'build');
  const go = await toolchain(root, analyzer);
  if (go.unavailable !== undefined) {
    await $`rm -rf ${output}`.quiet();
    console.warn(
      `warning: building tinfra without its Go analyzer because ${go.unavailable}; Gin and Fiber discovery will not work and this build cannot be released`,
    );
    return;
  }
  const sources = await sourceDigest(analyzer);
  const inputs = sha256(
    JSON.stringify([
      sources,
      go.version,
      go.settings,
      await fileDigest(go.wasmExec),
      await fileDigest(import.meta.path),
      await fileDigest(join(import.meta.dir, 'notices.ts')),
    ]),
  );
  if (!clean && (await upToDate(output, inputs))) return;

  await $`rm -rf ${output}`.quiet();
  await $`mkdir -p ${output}`.quiet();
  const modules = await compile(analyzer, output, go.wasmExec);
  const record: BuildRecord = {
    inputs,
    sources,
    go: go.version,
    modules,
    files: Object.fromEntries(
      await Promise.all(
        outputs.map(async (file) => [file, await fileDigest(join(output, file))] as const),
      ),
    ),
  };
  await Bun.write(join(output, 'analyzer.json'), `${JSON.stringify(record, null, 2)}\n`);
}
