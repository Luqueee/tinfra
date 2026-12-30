import { join, resolve } from 'node:path';
import { exec } from '../../process';
import type { PublicEntry } from '../entries';

interface Manifest {
  readonly peerDependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly exports?: Record<string, { readonly types: string }>;
}

export const readManifest = (directory: string): Promise<Manifest> =>
  Bun.file(join(directory, 'package.json')).json();

/** Packs every published workspace and installs the archives, with their peers, into `target`. */
export async function installPacked(
  root: string,
  entries: readonly PublicEntry[],
  target: string,
): Promise<void> {
  const workspaces = [...new Set(entries.map((entry) => entry.workspace))];
  const { devDependencies = {} } = await readManifest(root);
  const dependencies = new Map(
    Object.entries(devDependencies).filter(([name]) => /^@types\/(node|bun)$/.test(name)),
  );
  const archives: string[] = [];
  for (const [index, workspace] of workspaces.entries()) {
    const archive = join(target, `package-${index}.tgz`);
    exec('bun', ['pm', 'pack', '--filename', archive, '--ignore-scripts'], {
      cwd: resolve(root, workspace),
    });
    archives.push(archive);
    const { peerDependencies = {} } = await readManifest(resolve(root, workspace));
    for (const [name, range] of Object.entries(peerDependencies))
      if (!name.startsWith('@tinfra/') && name !== 'tinfra') dependencies.set(name, range);
  }
  await Bun.write(join(target, 'package.json'), '{ "private": true, "type": "module" }\n');
  exec(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...archives,
      ...[...dependencies].map(([name, range]) => `${name}@${range}`),
    ],
    { cwd: target },
  );
}
