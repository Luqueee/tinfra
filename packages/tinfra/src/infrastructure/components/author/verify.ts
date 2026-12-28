import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import { componentError } from '../errors';
import { hashRegular, readRegular } from '../format/files';
import { identity } from '../format/identity';
import { attempt, fail } from '../format/run';
import { checkManifest, parseManifest, serialize } from '../format/schemas';
import type { BuiltComponent, ComponentManifest } from '../model';
import type { Declared } from './declaration';
import { checkImports } from './imports';
import type { Session } from './inputs';
import { lockedEntry, readLock } from './lockfile';
import type { LockEntry, LockEntries } from './lockfile';

/** The only manifest a declaration and its lock entry can produce. Throws. */
export function expectedManifest(
  component: Declared,
  locked: LockEntry,
  session: Session,
): ComponentManifest {
  const inputs = new Map(locked.inputs.map((input) => [input.from, input]));
  const files = component.files.map(({ path, from }) => {
    const input = inputs.get(from);
    if (!input)
      throw componentError('lock-invalid', 'components.lock misses an input', {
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
  if (Buffer.byteLength(serialize(manifest)) > session.limits.manifestBytes)
    throw componentError('limit-exceeded', 'The manifest is too large', { component: id });
  return checkManifest(manifest, session.limits);
}

/** Every entry below `directory`, rejecting links and special files. */
async function walk(directory: string, component: string, prefix = ''): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(join(directory, prefix), { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (!entry.isFile() && !entry.isDirectory())
      throw componentError('file-mismatch', 'Linked or special file in the output', {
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
async function checkFiles(directory: string, manifest: ComponentManifest) {
  const component = manifest.id;
  const reject = (file: string, reason: string) => {
    throw componentError('file-mismatch', reason, { component, file });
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

export function checkScripts(directory: string, manifest: ComponentManifest) {
  return attempt(
    { code: 'file-mismatch', reason: 'Cannot check the imports', component: manifest.id },
    () => checkImports(manifest, (path) => readFile(join(directory, 'files', path), 'utf8')),
  );
}

async function readOutput(directory: string, component: string, limit: number) {
  if (!(await lstat(directory)).isDirectory()) throw new Error('Not a directory');
  const bytes = await readRegular(join(directory, 'manifest.json'), limit);
  if (!bytes) throw componentError('limit-exceeded', 'The manifest is too large', { component });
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
      { code: 'output-missing', reason: 'No built output', component: id },
      () => readOutput(directory, id, session.limits.manifestBytes),
    );
    const manifest = yield* attempt(
      { code: 'manifest-invalid', reason: 'Invalid manifest', component: id },
      () => {
        const expected = expectedManifest(component, locked, session);
        parseManifest(text, session.limits, id);
        return text === serialize(expected) ? expected : undefined;
      },
    );
    if (!manifest)
      return yield* fail('manifest-invalid', 'Manifest differs from the declaration and lock', {
        component: id,
      });
    yield* attempt(
      { code: 'file-mismatch', reason: 'Cannot check the output', component: id },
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
