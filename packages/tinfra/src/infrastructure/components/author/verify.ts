import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import { componentError } from '../errors';
import { readRegular } from '../format/files';
import { identity } from '../format/identity';
import { attempt, fail } from '../format/run';
import { checkManifest, parseManifest, serialize } from '../format/schemas';
import { checkFiles } from '../format/tree';
import type { Limits } from '../format/paths';
import type { BuiltComponent, ComponentManifest } from '../model';
import type { Declared } from './declaration';
import { checkScripts } from '../format/imports';
import type { Session } from './session';
import { lockedEntry, readLock } from './lockfile';
import type { LockEntry, LockEntries } from './lockfile';

/** The only manifest a declaration and its lock entry can produce. Throws. */
export function expectedManifest(
  component: Declared,
  locked: LockEntry,
  limits: Limits,
): ComponentManifest {
  const inputs = new Map(locked.inputs.map((input) => [input.from, input]));
  const files = component.files.map(({ path, from }) => {
    const input = inputs.get(from);
    if (!input)
      throw componentError('lock_invalid', 'components.lock misses an input', {
        component: component.id,
        file: from,
      });
    return { path, size: input.size, sha256: input.sha256 };
  });
  const { id, entry, runtimes, target, license, notices, packages } = component;
  const manifest: ComponentManifest = {
    version: 1,
    id,
    componentVersion: component.version,
    identity: identity({ packages, files, ...(target === undefined ? {} : { target }) }),
    ...(entry === undefined ? {} : { entry }),
    ...(runtimes === undefined ? {} : { runtimes }),
    ...(target === undefined ? {} : { target }),
    license,
    notices,
    packages,
    files,
  };
  if (Buffer.byteLength(serialize(manifest)) > limits.manifestBytes)
    throw componentError('limit_exceeded', 'The manifest is too large', { component: id });
  return checkManifest(manifest, limits);
}

async function readOutput(directory: string, component: string, limit: number) {
  if (!(await lstat(directory)).isDirectory()) throw new Error('Not a directory');
  const bytes = await readRegular(join(directory, 'manifest.json'), limit);
  if (!bytes) throw componentError('limit_exceeded', 'The manifest is too large', { component });
  return bytes.toString('utf8');
}

export function built(manifest: ComponentManifest, directory: string): BuiltComponent {
  return {
    id: manifest.id,
    version: manifest.componentVersion,
    identity: manifest.identity,
    directory,
    files: manifest.files.length,
    bytes: manifest.files.reduce((sum, file) => sum + file.size, 0),
  };
}

/** Checks one built output against its declaration and lock. Reads only; runs nothing. */
export function verifyComponent(
  session: Session,
  component: Declared,
  lock: LockEntries | undefined,
) {
  const { id } = component;
  const directory = join(session.root, id);
  return Effect.gen(function* () {
    session.signal.throwIfAborted();
    const locked = yield* lockedEntry(lock, component);
    const text = yield* attempt(
      { code: 'output_missing', reason: 'No built output', component: id },
      () => readOutput(directory, id, session.limits.manifestBytes),
    );
    const manifest = yield* attempt(
      { code: 'manifest_invalid', reason: 'Invalid manifest', component: id },
      () => {
        const expected = expectedManifest(component, locked, session.limits);
        parseManifest(text, session.limits, id);
        return text === serialize(expected) ? expected : undefined;
      },
    );
    if (!manifest)
      return yield* fail('manifest_invalid', 'Manifest differs from the declaration and lock', {
        component: id,
      });
    yield* attempt(
      { code: 'file_mismatch', reason: 'Cannot check the output', component: id },
      () => checkFiles(directory, manifest),
    );
    yield* checkScripts(directory, manifest);
    return manifest;
  });
}

export function verifyComponents(session: Session, components: readonly Declared[]) {
  return Effect.gen(function* () {
    const lock = yield* readLock(session.cwd);
    const results: BuiltComponent[] = [];
    for (const component of components) {
      const manifest = yield* verifyComponent(session, component, lock);
      results.push(built(manifest, join(session.root, component.id)));
      session.emit('verified', component.id);
    }
    return results;
  });
}
