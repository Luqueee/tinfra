import { $ } from 'bun';
import { Schema } from 'effect';
import { join, resolve } from 'node:path';
import { exec } from '../process';

type Asset = { readonly id: string; readonly kind: string; readonly bytes: Buffer };

/** Writes the declaration and its inputs; `consumer-embedded.mjs` expects these contents. */
async function writeAssets(root: string, directory: string): Promise<Asset[]> {
  const counter = 'packages/tinfra/test/infrastructure/embedded/fixtures/counter.wasm';
  const assets = [
    { id: 'greeting', kind: 'text', bytes: Buffer.from('Hello from an embedded asset\n') },
    { id: 'settings', kind: 'json', bytes: Buffer.from('{"greeting":"hello","retries":3}\n') },
    { id: 'blob', kind: 'binary', bytes: Buffer.from(Array.from({ length: 256 }, (_, i) => i)) },
    {
      id: 'counter',
      kind: 'wasm',
      bytes: Buffer.from(await Bun.file(resolve(root, counter)).bytes()),
    },
  ];
  for (const { id, bytes } of assets) await Bun.write(join(directory, 'inputs', id), bytes);
  await Bun.write(
    join(directory, 'embedded.json'),
    JSON.stringify({
      assets: assets.map(({ id, kind }) => ({ id, kind, path: `inputs/${id}` })),
    }),
  );
  return assets;
}

/** A throwaway package whose two entries re-export the repository's embedded module. */
async function writePackage(root: string, directory: string): Promise<void> {
  const tinfra = Schema.decodeUnknownSync(
    Schema.Struct({ dependencies: Schema.Struct({ effect: Schema.String }) }),
  )(await Bun.file(resolve(root, 'packages/tinfra/package.json')).json());
  await Bun.write(
    join(directory, 'package.json'),
    JSON.stringify({
      name: 'tinfra-embedded-fixture',
      version: '0.0.0',
      type: 'module',
      files: ['dist'],
      exports: { '.': './dist/index.js', './nested/deep': './dist/nested/deep.js' },
      dependencies: { effect: tinfra.dependencies.effect },
    }),
  );
  const runtime = resolve(root, 'packages/tinfra/src/infrastructure/embedded');
  const entry = `export { embedded, EmbeddedError } from ${JSON.stringify(runtime)};\n`;
  await Bun.write(join(directory, 'src/index.ts'), entry);
  await Bun.write(join(directory, 'src/nested/deep.ts'), entry);
}

/** The tarball carries every asset as its own file and the module in a shared chunk. */
async function checkArchive(temp: string, archive: string, assets: Asset[]): Promise<void> {
  const staging = join(temp, 'embedded-staging');
  await $`mkdir ${staging}`.quiet();
  exec('tar', ['-xzf', archive, '-C', staging]);
  const dist = join(staging, 'package/dist');
  const scripts = await Promise.all(
    (await Array.fromAsync(new Bun.Glob('**/*.js').scan({ cwd: dist }))).map(async (name) => ({
      name,
      text: await Bun.file(join(dist, name)).text(),
    })),
  );
  if (
    !scripts.some(({ name, text }) => name.startsWith('chunks/') && text.includes('manifest.json'))
  )
    throw new Error('The fixture did not bundle the embedded module into a chunk');
  if (!(await Bun.file(join(dist, 'embedded/manifest.json')).exists()))
    throw new Error('The fixture tarball has no embedded manifest');
  for (const { id, bytes } of assets) {
    const packed = Bun.file(join(dist, 'embedded/assets', id));
    if (!(await packed.exists()) || !bytes.equals(await packed.bytes()))
      throw new Error(`The fixture tarball does not carry embedded asset ${id}`);
    if (scripts.some(({ text }) => text.includes(bytes.toString('base64'))))
      throw new Error(`Embedded asset ${id} is encoded into JavaScript`);
  }
}

/** Collects, bundles and packs the fixture package, and returns its tarball. */
export async function packEmbeddedFixture(root: string, temp: string): Promise<string> {
  const directory = join(temp, 'embedded-fixture');
  await writePackage(root, directory);
  const assets = await writeAssets(root, directory);
  exec(
    'bun',
    [
      'build',
      'src/index.ts',
      'src/nested/deep.ts',
      '--root=src',
      '--splitting',
      '--target=node',
      '--format=esm',
      '--packages=external',
      '--outdir=dist',
      '--chunk-naming=chunks/[name]-[hash].[ext]',
    ],
    { cwd: directory, stdio: 'inherit' },
  );
  const collector = resolve(root, 'tooling/distribution/src/build/embedded/collect.ts');
  exec('bun', [collector, directory], { stdio: 'inherit' });
  const archive = join(temp, 'embedded-fixture.tgz');
  exec('bun', ['pm', 'pack', '--filename', archive, '--ignore-scripts'], {
    cwd: directory,
    stdio: 'inherit',
  });
  await checkArchive(temp, archive, assets);
  return archive;
}

/** Runs the installed fixture under both runtimes from a directory other than the consumer root. */
export async function verifyEmbeddedConsumer(root: string, consumer: string): Promise<void> {
  const script = join(consumer, 'consumer-embedded.mjs');
  await Bun.write(script, Bun.file(resolve(root, 'tests/distribution/consumer-embedded.mjs')));
  const elsewhere = join(consumer, 'elsewhere');
  await $`mkdir ${elsewhere}`.quiet();
  for (const runtime of ['node', 'bun'])
    exec(runtime, [script], { cwd: elsewhere, stdio: 'inherit' });
}
