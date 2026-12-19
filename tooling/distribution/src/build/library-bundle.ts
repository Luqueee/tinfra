import { exec } from '../process';
import { resolve } from 'node:path';
import type { DistributionPackage } from '../workspaces';
import { finishClientsBundle } from './clients-bundle';

function dependencyNames(manifest: unknown): string[] {
  if (typeof manifest !== 'object' || manifest === null) throw new Error('Invalid Tinfra manifest');
  return ['dependencies', 'peerDependencies'].flatMap((key) => {
    const group: unknown = Reflect.get(manifest, key);
    if (typeof group !== 'object' || group === null) throw new Error(`Missing Tinfra ${key}`);
    return Object.keys(group);
  });
}
export async function bundleLibrary(root: string, item: DistributionPackage): Promise<void> {
  const dist = resolve(root, item.path, 'dist');
  const metafile = resolve(dist, 'grpc-metafile.json');
  const manifest: unknown = await Bun.file(resolve(root, item.path, 'package.json')).json();
  // Bundle only the patched grpc-js dependency tree. Never fold optional providers into entries.
  const external = dependencyNames(manifest).filter((name) => name !== '@grpc/grpc-js');
  exec(
    'bun',
    [
      'build',
      ...item.entries.map((entry) => entry.source),
      '--target=node',
      '--format=esm',
      '--splitting',
      `--root=${resolve(root, item.path, 'src')}`,
      `--outdir=${dist}`,
      '--chunk-naming=chunks/[name]-[hash].[ext]',
      `--metafile=${metafile}`,
      ...external.flatMap((name) => [`--external=${name}`, `--external=${name}/*`]),
    ],
    { cwd: root, stdio: 'inherit' },
  );
  const output = [...new Bun.Glob('**/*.js').scanSync({ cwd: dist, dot: true })].map((name) =>
    resolve(dist, name),
  );
  await finishClientsBundle(root, output, metafile, item.path);
}
