import { join, resolve } from 'node:path';
import { Effect } from 'effect';
import { encode } from '../format/archive';
import { componentError } from '../errors';
import type { ComponentError } from '../errors';
import { isOffline } from '../format/fetch';
import { atomicWrite, readRegular } from '../format/files';
import { compare, digest } from '../format/identity';
import { limits as defaults } from '../format/paths';
import type { Limits } from '../format/paths';
import { attempt, run } from '../format/run';
import { serialize } from '../format/schemas';
import type { ComponentManifest, ComponentOptions, PackedComponent } from '../model';
import { buildComponents } from './build';
import { declare } from './declaration';
import type { Declared } from './declaration';
import type { Session } from './session';
import { lockComponents, readLock } from './lockfile';
import { built, verifyComponent, verifyComponents } from './verify';

/** The archive entries, rechecked because the files are read again after verification. */
async function entries(directory: string, manifest: ComponentManifest) {
  const files = [];
  for (const { path, size, sha256 } of manifest.files.toSorted((a, b) => compare(a.path, b.path))) {
    const bytes = await readRegular(join(directory, 'files', path), size);
    if (bytes?.length !== size || digest(bytes) !== sha256)
      throw componentError('file_mismatch', 'File changed while packing', {
        component: manifest.id,
        file: path,
      });
    files.push({ name: `files/${path}`, bytes });
  }
  return [{ name: 'manifest.json', bytes: Buffer.from(serialize(manifest)) }, ...files];
}

async function write(session: Session, manifest: ComponentManifest): Promise<PackedComponent> {
  const directory = join(session.root, manifest.id);
  const stem = `${manifest.id}-${manifest.componentVersion}`;
  const bytes = await encode(await entries(directory, manifest));
  if (bytes.length > session.limits.archiveBytes)
    throw componentError('limit_exceeded', 'The archive is too large', { component: manifest.id });
  const archive = { file: `${stem}.tgz`, size: bytes.length, sha256: digest(bytes) };
  session.signal.throwIfAborted();
  const archivePath = join(session.root, archive.file);
  const descriptorPath = join(session.root, `${stem}.json`);
  await atomicWrite(archivePath, bytes);
  await atomicWrite(descriptorPath, serialize({ version: 1, manifest, archive }));
  return {
    ...built(manifest, directory),
    archive: archivePath,
    descriptor: descriptorPath,
    size: archive.size,
    sha256: archive.sha256,
  };
}

export function packComponents(session: Session, components: readonly Declared[]) {
  return Effect.gen(function* () {
    const lock = yield* readLock(session.cwd);
    const results: PackedComponent[] = [];
    for (const component of components) {
      const manifest = yield* verifyComponent(session, component, lock);
      results.push(
        yield* attempt(
          { code: 'output_missing', reason: 'Cannot write the archive', component: component.id },
          () => write(session, manifest),
        ),
      );
      session.emit('packed', component.id);
    }
    return results;
  });
}

type Operation<A> = (
  session: Session,
  components: readonly Declared[],
) => Effect.Effect<A, ComponentError>;

function declareAll(options: ComponentOptions) {
  const declared = options.components.map(declare);
  const ids = new Set(declared.map((component) => component.id));
  if (ids.size !== declared.length)
    throw componentError('declaration_invalid', 'Two components have the same id');
  return declared.toSorted((a, b) => compare(a.id, b.id));
}

/** `limits` is internal: tests shrink it. */
function operation<A>(work: Operation<A>) {
  return (options: ComponentOptions, limits: Limits = defaults): Promise<A> => {
    const cwd = resolve(options.cwd ?? '.');
    const signal = options.signal ?? new AbortController().signal;
    const session: Session = {
      cwd,
      signal,
      context: { cwd, signal },
      offline: isOffline(),
      limits,
      root: resolve(cwd, options.output ?? '.tinfra/components'),
      defaultRoot: options.output === undefined,
      emit: (type, id) => options.onEvent?.({ type, id }),
    };
    const program = attempt(
      { code: 'declaration_invalid', reason: 'Invalid component declaration' },
      () => declareAll(options),
    ).pipe(Effect.flatMap((components) => work(session, components)));
    return run(program, signal);
  };
}

export const lock = operation(lockComponents);
export const build = operation(buildComponents);
export const verify = operation(verifyComponents);
export const pack = operation(packComponents);
