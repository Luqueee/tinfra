import { Schema } from 'effect';
import { splitName } from '../format/archive';
import { componentError } from '../errors';
import type { ComponentErrorCode } from '../errors';
import { compare, digest } from '../format/identity';
import { conflictingPath, isId, limits } from '../format/paths';
import { runtime, version } from '../format/schemas';
import type { Component, ComponentPackage, ComponentRuntime, ComponentSource } from '../model';

const declaration = Schema.Struct({
  version,
  license: Schema.String,
  notices: Schema.Array(Schema.String),
  files: Schema.Array(
    Schema.Union([
      Schema.String,
      Schema.Struct({ path: Schema.String, from: Schema.optional(Schema.String) }),
    ]),
  ),
  entry: Schema.optional(Schema.String),
  runtimes: Schema.optional(Schema.Array(runtime)),
  target: Schema.optional(Schema.NonEmptyString),
  packages: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: Schema.NonEmptyString,
        version,
        license: Schema.String,
        notices: Schema.Array(Schema.String),
      }),
    ),
  ),
});

const decode = Schema.decodeUnknownSync(declaration, { onExcessProperty: 'error' });
type Decoded = typeof declaration.Type;

/** A declaration in canonical form: sorted, with defaults applied. */
export interface Declared {
  readonly id: string;
  readonly source: ComponentSource;
  readonly version: string;
  readonly license: string;
  readonly notices: readonly string[];
  readonly files: readonly { readonly path: string; readonly from: string }[];
  readonly entry?: string;
  readonly runtimes?: readonly ComponentRuntime[];
  readonly target?: string;
  readonly packages: readonly ComponentPackage[];
  readonly digest: string;
}

function reject(
  component: string,
  reason: string,
  file?: string,
  code?: ComponentErrorCode,
): never {
  const details = file === undefined ? { component } : { component, file };
  throw componentError(code ?? 'declaration_invalid', reason, details);
}

/** Lock entries and errors carry artifact names, so URLs and absolute paths are refused. */
function isArtifactName(name: string) {
  return name !== '' && !name.includes('://') && !/^([A-Za-z]:|[/\\])/.test(name);
}

function filesOf(id: string, value: Decoded) {
  const files = value.files
    .map((file) =>
      typeof file === 'string'
        ? { path: file, from: file }
        : { path: file.path, from: file.from ?? file.path },
    )
    .toSorted((a, b) => compare(a.path, b.path));
  if (files.length === 0) reject(id, 'A component needs at least one file');
  if (files.length > limits.files) reject(id, 'Too many files', undefined, 'limit_exceeded');
  const conflict = conflictingPath(files.map((file) => file.path));
  if (conflict !== undefined) reject(id, 'Invalid or colliding logical path', conflict);
  const long = files.find((file) => !splitName(`files/${file.path}`));
  if (long) reject(id, 'Path does not fit a ustar archive entry', long.path);
  if (!files.every((file) => isArtifactName(file.from)))
    reject(id, 'An artifact name must be a relative name, not a URL or absolute path');
  return files;
}

function checkLicenses(id: string, value: Decoded, listed: ReadonlySet<string>) {
  const packages = value.packages ?? [];
  if (value.license.trim() === '' || packages.some((item) => item.license.trim() === ''))
    reject(id, 'Missing license', undefined, 'license_missing');
  if (value.notices.length === 0) reject(id, 'Missing notice', undefined, 'license_missing');
  const missing = [...value.notices, ...packages.flatMap((item) => item.notices)].find(
    (path) => !listed.has(path),
  );
  if (missing !== undefined)
    reject(id, 'Notice is not listed in files', missing, 'license_missing');
  const names = new Set(packages.map((item) => `${item.name}@${item.version}`));
  if (names.size !== packages.length) reject(id, 'A package is declared twice');
}

function moduleOf(id: string, value: Decoded, listed: ReadonlySet<string>) {
  const { entry, runtimes } = value;
  if (entry === undefined) {
    if (runtimes) reject(id, 'Runtimes need an entry');
    return {};
  }
  if (!listed.has(entry) || !/\.m?js$/.test(entry))
    reject(id, 'The entry must be a declared .js or .mjs file', entry);
  const sorted = [...new Set(runtimes ?? (['bun', 'node'] as const))].toSorted(compare);
  if (sorted.length === 0 || sorted.length !== (runtimes?.length ?? 2))
    reject(id, 'Runtimes must be a nonempty list without repeats');
  return { entry, runtimes: sorted };
}

function packagesOf(value: Decoded): readonly ComponentPackage[] {
  return (value.packages ?? [])
    .map((item) => ({
      name: item.name,
      version: item.version,
      license: item.license,
      notices: item.notices.toSorted(compare),
    }))
    .toSorted((a, b) => compare(a.name, b.name) || compare(a.version, b.version));
}

function structure(component: Component): Decoded {
  if ('archive' in component.manifest)
    throw componentError('declaration_invalid', 'The component is already packed', {
      component: component.id,
    });
  try {
    return decode(component.manifest);
  } catch (cause) {
    throw componentError('declaration_invalid', 'Malformed component declaration', {
      component: component.id,
      cause,
    });
  }
}

/** Validates a declaration without any I/O. Throws `ComponentError`. */
export function declare(component: Component): Declared {
  const { id, source } = component;
  if (typeof id !== 'string' || !isId(id) || id.length > 100)
    throw componentError('declaration_invalid', 'A component id must be kebab-case');
  const value = structure(component);
  const files = filesOf(id, value);
  const listed = new Set(files.map((file) => file.path));
  checkLicenses(id, value, listed);
  const canonical = {
    version: value.version,
    license: value.license,
    notices: value.notices.toSorted(compare),
    files,
    ...moduleOf(id, value, listed),
    ...(value.target === undefined ? {} : { target: value.target }),
    packages: packagesOf(value),
  };
  return { id, source, ...canonical, digest: digest(JSON.stringify(canonical)) };
}
