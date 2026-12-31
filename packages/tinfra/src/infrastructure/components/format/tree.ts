import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { componentError } from '../errors';
import type { ComponentManifest } from '../model';
import { hashRegular } from './files';

/** Every entry below `directory`, rejecting links and special files. */
async function walk(directory: string, component: string, prefix = ''): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (!entry.isFile() && !entry.isDirectory())
      throw componentError('file_mismatch', 'Linked or special file in the output', {
        component,
        file: path,
      });
    found.push(entry.isDirectory() ? `${path}/` : path);
    if (entry.isDirectory()) found.push(...(await walk(directory, component, path)));
  }
  return found;
}

function layout(manifest: ComponentManifest) {
  const expected = new Set(['manifest.json', 'files/']);
  for (const { path } of manifest.files) {
    const segments = `files/${path}`.split('/');
    for (let depth = 2; depth < segments.length; depth++)
      expected.add(`${segments.slice(0, depth).join('/')}/`);
    expected.add(segments.join('/'));
  }
  return expected;
}

/** The directory holds exactly the manifest's files, unchanged. */
export async function checkFiles(directory: string, manifest: ComponentManifest) {
  const component = manifest.id;
  const reject = (file: string, reason: string) => {
    throw componentError('file_mismatch', reason, { component, file });
  };
  const expected = layout(manifest);
  for (const path of await walk(directory, component))
    if (!expected.delete(path)) reject(path, 'Unexpected file in the output');
  const [absent] = expected;
  if (absent !== undefined) reject(absent, 'Missing file in the output');
  for (const { path, size, sha256 } of manifest.files) {
    const actual = await hashRegular(join(directory, 'files', path));
    if (actual.links > 1 || actual.size !== size || actual.sha256 !== sha256)
      reject(path, 'File differs from the manifest');
  }
}
