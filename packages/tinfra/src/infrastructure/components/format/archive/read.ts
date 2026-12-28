import { dirname, join } from 'node:path';
import { Effect } from 'effect';
import { componentError } from '../../errors';
import { readRegular } from '../files';
import { digest } from '../identity';
import { limits as defaults } from '../paths';
import type { Limits } from '../paths';
import { attempt, fail, run } from '../run';
import { parseDescriptor, serialize } from '../schemas';
import type { PackedDescriptor } from '../schemas';
import type { ComponentManifest } from '../../model';
import { decode } from './tar';
import type { TarEntry } from './tar';

export interface PackedContents {
  readonly manifest: ComponentManifest;
  /** Keyed by logical path. */
  readonly files: ReadonlyMap<string, Uint8Array>;
}

const unreadable = { code: 'archive-invalid', reason: 'Cannot read the packed component' } as const;

function descriptorAt(path: string, bounds: Limits) {
  return attempt(unreadable, async () => {
    const bytes = await readRegular(path, bounds.manifestBytes + 4096);
    if (!bytes) throw componentError('limit-exceeded', 'Component descriptor is too large');
    return parseDescriptor(bytes.toString('utf8'), bounds);
  });
}

function archiveOf(directory: string, descriptor: PackedDescriptor, bounds: Limits) {
  const { file, size, sha256 } = descriptor.archive;
  const component = descriptor.manifest.id;
  return Effect.gen(function* () {
    if (size > bounds.archiveBytes)
      return yield* fail('limit-exceeded', 'Component archive is too large', { component, file });
    const bytes = yield* attempt({ ...unreadable, component, file }, () =>
      readRegular(join(directory, file), size),
    );
    if (bytes?.length !== size || digest(bytes) !== sha256)
      return yield* fail('archive-invalid', 'Archive does not match its descriptor', {
        component,
        file,
      });
    return bytes;
  });
}

function entriesOf(bytes: Uint8Array, component: string, bounds: Limits) {
  // Headers and padding cost less than 1 KiB per entry.
  const expanded = bounds.totalBytes + bounds.manifestBytes + (bounds.files + 2) * 1024;
  return Effect.tryPromise({
    try: () => decode(bytes, expanded, bounds.files + 1),
    catch: (cause) =>
      cause instanceof RangeError
        ? componentError('limit-exceeded', 'Archive expands too far', { component, cause })
        : componentError('archive-invalid', 'Malformed component archive', { component, cause }),
  });
}

/** Matches the entries against the trusted manifest. */
function contents(manifest: ComponentManifest, entries: readonly TarEntry[]) {
  const component = manifest.id;
  const [first, ...rest] = entries;
  if (first?.name !== 'manifest.json' || !Buffer.from(serialize(manifest)).equals(first.bytes))
    return fail('manifest-invalid', 'Archive manifest differs from its descriptor', { component });
  const found = new Map(rest.map((entry) => [entry.name, entry.bytes]));
  const files = new Map<string, Uint8Array>();
  for (const { path, size, sha256 } of manifest.files) {
    const bytes = found.get(`files/${path}`);
    if (bytes?.length !== size || digest(bytes) !== sha256)
      return fail('file-mismatch', 'Packed file is missing or differs', { component, file: path });
    files.set(path, bytes);
  }
  if (found.size !== files.size)
    return fail('file-mismatch', 'Archive holds undeclared files', { component });
  return Effect.succeed({ manifest, files });
}

/** The verified content of the archive bytes a trusted descriptor names. */
export function unpack(descriptor: PackedDescriptor, bytes: Uint8Array, bounds: Limits) {
  return entriesOf(bytes, descriptor.manifest.id, bounds).pipe(
    Effect.flatMap((entries) => contents(descriptor.manifest, entries)),
  );
}

/** Reads a packed component, trusting only the descriptor. Nothing is written or executed. */
export function readPacked(
  descriptorFile: string,
  signal: AbortSignal,
  bounds: Limits = defaults,
): Promise<PackedContents> {
  const program = Effect.gen(function* () {
    const descriptor = yield* descriptorAt(descriptorFile, bounds);
    const bytes = yield* archiveOf(dirname(descriptorFile), descriptor, bounds);
    signal.throwIfAborted();
    const entries = yield* entriesOf(bytes, descriptor.manifest.id, bounds);
    signal.throwIfAborted();
    return yield* contents(descriptor.manifest, entries);
  });
  return run(program, signal);
}
