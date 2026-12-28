import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Effect } from 'effect';
import { componentError } from '../errors';
import { readRegular } from '../format/files';
import { attempt, fail } from '../format/run';
import { parseManifest, serialize } from '../format/schemas';
import type { BuiltComponent, ComponentManifest } from '../model';
import type { Declared } from './declaration';
import { fetchArtifact } from './inputs';
import type { Session } from './inputs';
import { lockedEntry, readLock } from './lockfile';
import type { LockEntry, LockEntries } from './lockfile';
import { built, checkScripts, expectedManifest } from './verify';

/** Fetches one locked input into every path that uses it. */
async function stage(
  session: Session,
  component: Declared,
  input: LockEntry['inputs'][number],
  staging: string,
) {
  const { from } = input;
  const targets = component.files
    .filter((file) => file.from === from)
    .map((file) => join(staging, 'files', file.path));
  const [first, ...copies] = targets;
  if (first === undefined) return;
  const drift = () =>
    componentError('lock-drift', 'Input differs from components.lock', {
      component: component.id,
      file: from,
    });
  await mkdir(dirname(first), { recursive: true });
  const handle = await open(first, 'wx');
  try {
    const actual = await fetchArtifact(session, {
      component,
      from,
      bound: { bytes: input.size, exceeded: drift },
      sink: (chunk) => handle.writeFile(chunk),
    });
    if (actual.size !== input.size || actual.sha256 !== input.sha256) throw drift();
  } finally {
    await handle.close();
  }
  for (const copy of copies) {
    await mkdir(dirname(copy), { recursive: true });
    await copyFile(first, copy);
  }
}

async function exists(path: string) {
  return lstat(path).then(
    (status) => status,
    (error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    },
  );
}

/** Only a directory this build could have produced may be replaced. */
async function replaceable(session: Session, component: string) {
  const directory = join(session.root, component);
  const status = await exists(directory);
  if (!status) return false;
  try {
    const bytes = status.isDirectory()
      ? await readRegular(join(directory, 'manifest.json'), session.limits.manifestBytes)
      : undefined;
    if (bytes && parseManifest(bytes.toString('utf8'), session.limits).id === component)
      return true;
  } catch {
    // Reported below: whatever is there is not ours.
  }
  throw componentError('file-mismatch', 'Refusing to replace a directory Tinfra did not build', {
    component,
  });
}

/** Renames the staged output into place, restoring the previous one if that fails. */
async function publish(session: Session, component: string, staging: string) {
  const directory = join(session.root, component);
  const previous = `${staging}.previous`;
  const replacing = await replaceable(session, component);
  session.signal.throwIfAborted();
  if (replacing) await rename(directory, previous);
  try {
    await rename(staging, directory);
  } catch (error) {
    if (replacing) await rename(previous, directory);
    throw error;
  }
  await rm(previous, { recursive: true, force: true });
}

async function fill(
  session: Session,
  component: Declared,
  locked: LockEntry,
  staging: string,
): Promise<ComponentManifest> {
  const manifest = expectedManifest(component, locked, session);
  await mkdir(join(staging, 'files'), { recursive: true });
  for (const input of locked.inputs) await stage(session, component, input, staging);
  await writeFile(join(staging, 'manifest.json'), serialize(manifest), { flag: 'wx' });
  return manifest;
}

async function prepareRoot(session: Session) {
  await mkdir(session.root, { recursive: true });
  if (session.defaultRoot && !(await exists(join(session.root, '.gitignore'))))
    await writeFile(join(session.root, '.gitignore'), '*\n');
}

function buildComponent(session: Session, component: Declared, lock: LockEntries | undefined) {
  const { id } = component;
  const failure = {
    code: 'output-missing',
    reason: 'Cannot write the output',
    component: id,
  } as const;
  // Staged beside the output so that publishing is a rename.
  const staging = join(session.root, `.${id}-${randomUUID()}`);
  return Effect.gen(function* () {
    session.signal.throwIfAborted();
    const locked = yield* lockedEntry(lock, component);
    session.emit('reading', id);
    return yield* Effect.gen(function* () {
      yield* attempt(failure, () => prepareRoot(session));
      yield* attempt(failure, () => replaceable(session, id));
      const manifest = yield* attempt(failure, () => fill(session, component, locked, staging));
      yield* checkScripts(staging, manifest);
      yield* attempt(failure, () => publish(session, id, staging));
      return built(manifest, join(session.root, id));
    }).pipe(Effect.ensuring(Effect.promise(() => rm(staging, { recursive: true, force: true }))));
  });
}

export function buildComponents(session: Session, components: readonly Declared[]) {
  return Effect.gen(function* () {
    const lock = yield* readLock(session.cwd);
    if (!lock) return yield* fail('lock-missing', 'There is no components.lock');
    const results: BuiltComponent[] = [];
    for (const component of components) {
      results.push(yield* buildComponent(session, component, lock));
      session.emit('built', component.id);
    }
    return results;
  });
}
