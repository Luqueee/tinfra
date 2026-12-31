import { mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { currentOwner, formatOwner, isGone, ownerLabel, parseOwner } from './owner';
import type { ContainerRuntime } from './model';

const statePrefix = 'tinfra-state-';

/**
 * Removes the containers that a session of a process that no longer exists left behind.
 *
 * Only containers whose `tinfra.owner` label names this host and a process that is provably gone are
 * removed: never one with a live owner, another host, no label, or an owner that cannot be read.
 *
 * @param runtime - The platform to list and remove from.
 * @param options - `signal`: cancels the sweep.
 * @returns The ids of the containers it removed.
 */
export async function reapOrphans(
  runtime: ContainerRuntime,
  options: { readonly signal: AbortSignal },
): Promise<readonly string[]> {
  const orphans: string[] = [];
  for (const { id, value } of await runtime.list(ownerLabel)) {
    const owner = parseOwner(value);
    if (owner && (await isGone(owner))) orphans.push(id);
  }
  if (orphans.length > 0) await runtime.removeAll(orphans, options);
  return orphans;
}

/** A private directory under the OS temporary directory, marked as owned by this process. */
export async function createStateDirectory(): Promise<string> {
  const directory = await realpath(await mkdtemp(join(tmpdir(), statePrefix)));
  try {
    // Renamed into place: the sweep never reads half an owner and takes the process for gone.
    const draft = join(directory, 'owner.new');
    await writeFile(draft, formatOwner(await currentOwner()));
    await rename(draft, join(directory, 'owner'));
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

/** Removes a directory {@link createStateDirectory} made; a process stopping may still write. */
export function removeStateDirectory(directory: string): Promise<void> {
  return rm(directory, { recursive: true, force: true, maxRetries: 5 });
}

/**
 * Removes the state directories of processes that are provably gone, by the same rule as
 * {@link reapOrphans}; a directory without a readable owner stays.
 *
 * @returns The directories it removed.
 */
export async function reapStateDirectories(): Promise<readonly string[]> {
  const removed: string[] = [];
  for (const name of await readdir(tmpdir())) {
    if (!name.startsWith(statePrefix)) continue;
    const directory = join(tmpdir(), name);
    const owner = await readFile(join(directory, 'owner'), 'utf8').then(
      parseOwner,
      () => undefined,
    );
    if (!owner || !(await isGone(owner))) continue;
    // Another user's or a concurrently removed directory is not this sweep's problem.
    await removeStateDirectory(directory).then(
      () => removed.push(directory),
      () => {},
    );
  }
  return removed;
}
