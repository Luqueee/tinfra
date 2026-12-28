import { lstat, utimes } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { componentError } from '../errors';
import { readRegular } from '../format/files';
import type { Limits } from '../format/paths';
import { parseManifest } from '../format/schemas';
import { checkFiles } from '../format/tree';
import type { ComponentManifest } from '../model';

/** `TINFRA_CACHE_DIR`, else the user's cache directory. Resolved per operation; creates nothing. */
export function storeRoot(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env['TINFRA_CACHE_DIR'];
  if (explicit) {
    if (!isAbsolute(explicit))
      throw componentError('store-unavailable', 'TINFRA_CACHE_DIR must be an absolute path');
    return join(explicit, 'components', 'v1');
  }
  const xdg = env['XDG_CACHE_HOME'];
  const cache = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.cache');
  return join(cache, 'tinfra', 'components', 'v1');
}

export const entryPath = (root: string, identity: string) => join(root, identity);
export const lockPath = (root: string, identity: string) => join(root, 'locks', identity);
export const stagingPath = (root: string) => join(root, 'staging');

export const isIdentity = (name: string) => /^[a-f0-9]{64}$/.test(name);

export function isMissing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** The status of `path` without following a link, or undefined when nothing is there. */
export async function statusOf(path: string) {
  return lstat(path).catch((error: unknown) => {
    if (isMissing(error)) return undefined;
    throw error;
  });
}

/**
 * False when there is no entry; true when its files are exactly the trusted manifest's. Anything
 * else throws `file-mismatch`.
 */
export async function checkEntry(directory: string, manifest: ComponentManifest): Promise<boolean> {
  const details = { component: manifest.id };
  try {
    const status = await statusOf(directory);
    if (!status) return false;
    if (!status.isDirectory())
      throw componentError('file-mismatch', 'The stored entry is not a directory', details);
    await checkFiles(directory, manifest);
    return true;
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'ComponentError') throw cause;
    throw componentError('file-mismatch', 'Cannot check the stored entry', { ...details, cause });
  }
}

/** The manifest stored in an entry, only when its content gives the directory's name. */
export async function storedManifest(root: string, identity: string, limits: Limits) {
  const directory = entryPath(root, identity);
  const bytes = await readRegular(join(directory, 'manifest.json'), limits.manifestBytes);
  if (!bytes) throw componentError('limit-exceeded', 'The manifest is too large');
  const manifest = parseManifest(bytes.toString('utf8'), limits);
  if (manifest.identity !== identity)
    throw componentError('file-mismatch', 'The manifest does not belong to this entry', {
      component: manifest.id,
    });
  return manifest;
}

/** Last use is the lock file's mtime; a read-only store keeps the old one. */
export async function touch(path: string) {
  const now = new Date();
  await utimes(path, now, now).catch(() => {});
}
