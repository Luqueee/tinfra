import { Schema } from 'effect';
import { componentError } from '../errors';
import type { ComponentManifest } from '../model';
import { identity } from './identity';
import { conflictingPath, isId, isLogicalPath } from './paths';
import type { Limits } from './paths';

export const size = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
export const sha256 = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));
export const version = Schema.String.check(
  Schema.isPattern(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/,
  ),
);
export const runtime = Schema.Literals(['node', 'bun']);

/** Field order is the serialized order. */
const manifest = Schema.Struct({
  version: Schema.Literal(1),
  id: Schema.String,
  componentVersion: version,
  identity: sha256,
  entry: Schema.optionalKey(Schema.String),
  runtimes: Schema.optionalKey(Schema.Array(runtime)),
  target: Schema.optionalKey(Schema.NonEmptyString),
  license: Schema.NonEmptyString,
  notices: Schema.Array(Schema.String),
  packages: Schema.Array(
    Schema.Struct({
      name: Schema.NonEmptyString,
      version,
      license: Schema.NonEmptyString,
      notices: Schema.Array(Schema.String),
    }),
  ),
  files: Schema.Array(Schema.Struct({ path: Schema.String, size, sha256 })),
});

const strict = { onExcessProperty: 'error' } as const;
const decodeStructure = Schema.decodeUnknownSync(manifest, strict);
const decodeEnvelope = Schema.decodeUnknownSync(
  Schema.Struct({
    version: Schema.Literal(1),
    manifest: Schema.Unknown,
    archive: Schema.Struct({
      file: Schema.String.check(Schema.makeFilter(isLogicalPath)),
      size,
      sha256,
    }),
  }),
  strict,
);

export interface ComponentDescriptor {
  readonly version: 1;
  readonly manifest: ComponentManifest;
  readonly archive: { readonly file: string; readonly size: number; readonly sha256: string };
}

export function serialize(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function parse<A>(text: string, decode: (value: unknown) => A, component?: string): A {
  try {
    const value: unknown = JSON.parse(text);
    return decode(value);
  } catch (cause) {
    const details = component === undefined ? { cause } : { component, cause };
    throw componentError('manifest-invalid', 'Unknown or malformed component manifest', details);
  }
}

/** Rules a structurally valid manifest must still satisfy. Throws. */
export function checkManifest(value: ComponentManifest, bounds: Limits): ComponentManifest {
  const component = value.id;
  const paths = value.files.map((file) => file.path);
  const total = value.files.reduce((sum, file) => sum + file.size, 0);
  const tooLarge = value.files.some((file) => file.size > bounds.fileBytes);
  if (paths.length > bounds.files || total > bounds.totalBytes || tooLarge)
    throw componentError('limit-exceeded', 'Component exceeds the size limits', { component });
  const listed = new Set(paths);
  const referenced = [
    ...value.notices,
    ...value.packages.flatMap((item) => item.notices),
    ...(value.entry === undefined ? [] : [value.entry]),
  ];
  if (
    !isId(component) ||
    conflictingPath(paths) !== undefined ||
    !referenced.every((path) => listed.has(path)) ||
    identity(value) !== value.identity
  )
    throw componentError('manifest-invalid', 'Inconsistent component manifest', { component });
  return value;
}

export function parseManifest(text: string, bounds: Limits, component?: string): ComponentManifest {
  return checkManifest(parse(text, decodeStructure, component), bounds);
}

export function parseDescriptor(text: string, bounds: Limits): ComponentDescriptor {
  const envelope = parse(text, decodeEnvelope);
  const decoded = parse(JSON.stringify(envelope.manifest), decodeStructure);
  return { ...envelope, manifest: checkManifest(decoded, bounds) };
}
