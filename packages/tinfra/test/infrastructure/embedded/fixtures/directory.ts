import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

type Assets = Record<string, readonly [kind: string, content: string | Uint8Array]>;

const created: string[] = [];

export const removeDirectories = () =>
  Promise.all(created.splice(0).map((path) => rm(path, { recursive: true, force: true })));

export async function emptyDirectory() {
  const path = await mkdtemp(join(tmpdir(), 'tinfra-embedded-'));
  created.push(path);
  return { path, url: pathToFileURL(`${path}/`) };
}

export function manifestEntry(id: string, kind: string, content: string | Uint8Array) {
  return {
    id,
    kind,
    file: `assets/${id}`,
    size: Buffer.byteLength(content),
    sha256: createHash('sha256').update(content).digest('hex'),
  };
}

/** A temporary `dist/embedded` directory with a manifest matching the given assets. */
export async function embeddedDirectory(assets: Assets) {
  const directory = await emptyDirectory();
  await mkdir(join(directory.path, 'assets'));
  const entries = [];
  for (const [id, [kind, content]] of Object.entries(assets)) {
    await writeFile(join(directory.path, 'assets', id), content);
    entries.push(manifestEntry(id, kind, content));
  }
  await writeFile(
    join(directory.path, 'manifest.json'),
    JSON.stringify({ version: 1, assets: entries }),
  );
  return directory;
}
