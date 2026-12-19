import { $ } from 'bun';
import { dirname, join, relative, resolve } from 'node:path';

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid bundle metadata');
  return Object.fromEntries(Object.entries(value));
}

async function packageDirectory(input: string): Promise<string> {
  let dir = dirname(input);
  while (dir !== dirname(dir)) {
    const manifest = Bun.file(join(dir, 'package.json'));
    if (await manifest.exists()) {
      const info = object(await manifest.json());
      if (typeof info.name === 'string' && typeof info.version === 'string') return dir;
    }
    dir = dirname(dir);
  }
  throw new Error(`Missing bundled dependency manifest: ${input}`);
}

async function copyLicenses(root: string, metafile: string, packagePath: string): Promise<void> {
  const meta = object(await Bun.file(metafile).json());
  const packages = new Set<string>();
  for (const input of Object.keys(object(meta.inputs))) {
    if (!input.includes('node_modules/')) continue;
    packages.add(await packageDirectory(resolve(root, input)));
  }
  for (const dir of packages) {
    const info = object(await Bun.file(join(dir, 'package.json')).json());
    if (typeof info.name !== 'string' || typeof info.version !== 'string')
      throw new Error(`Invalid bundled dependency manifest: ${dir}`);
    const licenses = (
      await Array.fromAsync(new Bun.Glob('*').scan({ cwd: dir, dot: true }))
    ).filter((name) => /^(license|notice|copying)(\.|$)/i.test(name));
    if (!licenses.length) throw new Error(`Missing bundled dependency license: ${info.name}`);
    const dest = resolve(
      root,
      packagePath,
      'dist/licenses',
      `${encodeURIComponent(info.name)}@${info.version}`,
    );
    for (const name of licenses) await Bun.write(join(dest, name), Bun.file(join(dir, name)));
  }
}

export async function finishClientsBundle(
  root: string,
  output: readonly string[],
  metafile: string,
  packagePath: string,
): Promise<void> {
  const grpc = (
    await $`realpath ${resolve(root, packagePath, 'node_modules/@grpc/grpc-js')}`.text()
  ).trim();
  const credentials = await Bun.file(join(grpc, 'build/src/channel-credentials.js')).text();
  if (!credentials.includes('net_1.isIP)(remoteHost)'))
    throw new Error('The required grpc-js IP SNI patch is not installed');
  const original = JSON.stringify(join(grpc, 'build/src'));
  const assets = resolve(root, packagePath, 'dist/grpc/build/src');
  let replaced = 0;
  for (const file of output) {
    const path = resolve(root, file);
    const bundle = await Bun.file(path).text();
    const parts = bundle.split(original);
    if (parts.length === 1) continue;
    replaced += parts.length - 1;
    const assetPath = JSON.stringify(relative(dirname(path), assets).replaceAll('\\', '/'));
    await Bun.write(
      path,
      `import { fileURLToPath as __tinfraFileURLToPath } from 'node:url';\n` +
        parts.join(`__tinfraFileURLToPath(new URL(${assetPath}, import.meta.url))`),
    );
  }
  if (replaced !== 2) throw new Error('Unexpected grpc-js bundled asset paths');
  const protoDestination = resolve(root, packagePath, 'dist/grpc/proto');
  await $`mkdir -p ${protoDestination}`.quiet();
  await $`cp -r ${join(grpc, 'proto')}/. ${protoDestination}`.quiet();
  await copyLicenses(root, metafile, packagePath);
  await $`rm ${metafile}`.quiet();
}
