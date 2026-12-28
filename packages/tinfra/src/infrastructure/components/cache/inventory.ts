import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import { componentError } from '../errors';
import type { ComponentError } from '../errors';
import type { Limits } from '../format/paths';
import { attempt, fail } from '../format/run';
import { checkFiles } from '../format/tree';
import type { CacheCheck, CacheCleanup, CacheEntry, CacheSkipped } from '../model';
import { lockFile, tryLock } from './lock';
import type { Wait } from './lock';
import {
  entryPath,
  isIdentity,
  isMissing,
  lockPath,
  stagingPath,
  statusOf,
  storedManifest,
} from './store';

export interface Store {
  readonly root: string;
  readonly limits: Limits;
  readonly wait: Wait;
}

const unavailable = {
  code: 'store-unavailable',
  reason: 'Cannot read or change the store',
} as const;

const io = <A>(work: () => Promise<A>) => attempt(unavailable, work);

async function namesIn(directory: string, directoriesOnly: boolean) {
  const found = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  return found
    .filter((entry) => !directoriesOnly || entry.isDirectory())
    .map((entry) => entry.name);
}

const identities = (store: Store) =>
  io(async () => (await namesIn(store.root, true)).filter(isIdentity).toSorted());

async function lastUsed(store: Store, identity: string) {
  return (await statusOf(lockPath(store.root, identity)))?.mtime;
}

/** What the cached manifest says; an unreadable one leaves only the location. */
async function describe(store: Store, identity: string) {
  const used = await lastUsed(store, identity);
  const manifest = await storedManifest(store.root, identity, store.limits).catch(() => undefined);
  const entry: CacheEntry = {
    identity,
    ...(manifest === undefined ? {} : { id: manifest.id, version: manifest.componentVersion }),
    directory: entryPath(store.root, identity),
    files: manifest?.files.length ?? 0,
    bytes: manifest?.files.reduce((sum, file) => sum + file.size, 0) ?? 0,
    ...(used === undefined ? {} : { lastUsed: used }),
  };
  return entry;
}

export function listEntries(store: Store) {
  return Effect.flatMap(identities(store), (found) =>
    Effect.forEach(found, (identity) => io(() => describe(store, identity))),
  );
}

async function inspect(store: Store, identity: string): Promise<CacheCheck> {
  const entry = await describe(store, identity);
  try {
    const manifest = await storedManifest(store.root, identity, store.limits);
    await checkFiles(entry.directory, manifest);
    return { ...entry, valid: true };
  } catch (error) {
    const reason = error instanceof Error && error.name === 'ComponentError';
    return { ...entry, valid: false, reason: reason ? error.message : 'Cannot read the entry' };
  }
}

/** Under a shared lock when there is one; verifying creates nothing and is not a use. */
function verifyEntry(store: Store, identity: string) {
  const path = lockPath(store.root, identity);
  return Effect.gen(function* () {
    if (yield* io(() => statusOf(path))) yield* lockFile(path, 'shared', { wait: store.wait });
    // An entry removed meanwhile is not reported.
    if (!(yield* io(() => statusOf(entryPath(store.root, identity))))) return [];
    return [yield* io(() => inspect(store, identity))];
  }).pipe(Effect.scoped);
}

export function verifyEntries(store: Store) {
  return Effect.flatMap(identities(store), (found) =>
    Effect.map(
      Effect.forEach(found, (identity) => verifyEntry(store, identity)),
      (checks) => checks.flat(),
    ),
  );
}

/** Renames the entry out of sight first, so no reader can find half of it. */
async function discard(store: Store, path: string, identity: string) {
  const staging = stagingPath(store.root);
  await mkdir(staging, { recursive: true, mode: 0o700 });
  const doomed = join(staging, `${identity}-${randomUUID()}`);
  await rename(path, doomed);
  await rm(doomed, { recursive: true, force: true });
}

/** Runs `work` under the exclusive lock, or returns why it could not be taken. */
function exclusively<A>(
  store: Store,
  identity: string,
  work: () => Promise<A>,
): Effect.Effect<A | 'in-use', ComponentError> {
  return Effect.suspend((): Effect.Effect<A | 'in-use', ComponentError> => {
    const held = tryLock(lockPath(store.root, identity), 'exclusive');
    if (held === 'busy') return Effect.succeed('in-use' as const);
    if (held === 'unavailable') return fail('store-unavailable', 'Cannot lock the store entry', {});
    return io(work).pipe(Effect.ensuring(Effect.sync(() => held.release())));
  });
}

const selects = (selector: string) => (entry: CacheEntry) =>
  `${entry.id}@${entry.version}` === selector ||
  (/^[a-f0-9]{8,64}$/.test(selector) && entry.identity.startsWith(selector));

function single(entries: readonly CacheEntry[], selector: string) {
  const matches = entries.filter(selects(selector)).map((entry) => entry.identity);
  const [first, ...others] = matches;
  if (first === undefined) throw componentError('entry-missing', `No entry matches "${selector}"`);
  if (others.length > 0)
    throw componentError('entry-ambiguous', `Several entries match "${selector}"`, { matches });
  return first;
}

export function removeEntry(store: Store, selector: string) {
  return Effect.gen(function* () {
    const entries = yield* listEntries(store);
    const identity = yield* attempt(unavailable, () => single(entries, selector));
    const path = entryPath(store.root, identity);
    const outcome = yield* exclusively(store, identity, async () => {
      if (await statusOf(path)) await discard(store, path, identity);
      return 'removed' as const;
    });
    return outcome === 'in-use'
      ? cleanup([], [{ identity, reason: outcome }])
      : cleanup([identity], []);
  });
}

function cleanup(removed: readonly string[], skipped: readonly CacheSkipped[]): CacheCleanup {
  return { removed, skipped };
}

type Outcome = 'removed' | 'kept' | CacheSkipped['reason'];

function pruneEntry(store: Store, identity: string, before: number) {
  return Effect.gen(function* () {
    const used = yield* io(() => lastUsed(store, identity));
    if (used !== undefined && used.getTime() >= before) return 'kept' satisfies Outcome;
    const outcome = yield* exclusively(store, identity, async (): Promise<Outcome> => {
      // Taking the lock created the file, so the next prune can decide.
      if (used === undefined) return 'unknown-use';
      // A reader may have used the entry since it was looked at.
      if (((await lastUsed(store, identity))?.getTime() ?? before) >= before) return 'kept';
      await discard(store, entryPath(store.root, identity), identity);
      return 'removed';
    });
    return outcome satisfies Outcome;
  });
}

/** Staging trees of writers that are gone: their lock is free. */
function sweep(store: Store) {
  const staging = stagingPath(store.root);
  return Effect.flatMap(
    io(() => namesIn(staging, false)),
    (names) =>
      Effect.forEach(
        names.filter((name) => isIdentity(name.slice(0, 64))),
        (name) =>
          exclusively(store, name.slice(0, 64), () =>
            rm(join(staging, name), { recursive: true, force: true }),
          ),
        { discard: true },
      ),
  );
}

export function pruneEntries(store: Store, olderThanDays: number) {
  return Effect.gen(function* () {
    if (!(olderThanDays >= 0))
      return yield* Effect.die(new RangeError('olderThanDays must be zero or more'));
    const before = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
    const removed: string[] = [];
    const skipped: CacheSkipped[] = [];
    for (const identity of yield* identities(store)) {
      const outcome = yield* pruneEntry(store, identity, before);
      if (outcome === 'removed') removed.push(identity);
      else if (outcome !== 'kept') skipped.push({ identity, reason: outcome });
    }
    yield* sweep(store);
    return cleanup(removed, skipped);
  });
}
