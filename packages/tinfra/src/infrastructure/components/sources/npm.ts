import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { Effect } from 'effect';
import { ComponentError, componentError } from '../errors';
import { attempt, fail, run } from '../format/run';
import type { ComponentSource, ComponentSourceContext } from '../model';
import { download, logicalPath, under } from './transport';
import type { Timing } from './transport';
import { readTarball } from './tar';

export interface NpmRegistryOptions {
  /** Pinned `dist.integrity` per exact version: `{ 'pkg@1.2.3': 'sha512-…' }`. */
  readonly integrity: Readonly<Record<string, string>>;
  readonly registry?: string | URL;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface NpmLimits {
  readonly tarballBytes: number;
  readonly expandedBytes: number;
  readonly timing?: Timing;
}

const npmLimits: NpmLimits = { tarballBytes: 128 * 1024 ** 2, expandedBytes: 512 * 1024 ** 2 };
const expand = promisify(gunzip);

const artifactName =
  /^((?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*)@(\d+\.\d+\.\d+(?:-[\dA-Za-z.-]+)?)\/(.+)$/;

export interface PackageArtifact {
  readonly pkg: string;
  readonly version: string;
  readonly path: string;
}

/** Splits `pkg@1.2.3/path`; ranges, tags and a missing path are not exact content. */
export function packageArtifact(name: string): PackageArtifact {
  const [, pkg, version, path] = artifactName.exec(name) ?? [];
  if (pkg === undefined || version === undefined || path === undefined)
    throw componentError(
      'input-failed',
      'Name the artifact as pkg@1.2.3/path or @scope/pkg@1.2.3/path, with an exact version',
    );
  return { pkg, version, path: logicalPath(path) };
}

interface Request {
  readonly artifact: PackageArtifact;
  readonly name: string;
  readonly context: ComponentSourceContext;
}

function pinned(options: NpmRegistryOptions, { artifact, name }: Request): string {
  const key = `${artifact.pkg}@${artifact.version}`;
  const value = Object.hasOwn(options.integrity, key) ? options.integrity[key] : undefined;
  if (value === undefined || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(value))
    throw componentError('input-failed', 'No sha512 integrity is pinned for this exact version', {
      file: name,
    });
  return value;
}

async function collect(stream: ReadableStream<Uint8Array>, limit: number): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw componentError('limit-exceeded', 'The package tarball is too large');
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks, size);
}

function unpack(bytes: Buffer, limit: number, file: string) {
  return Effect.tryPromise({
    try: async () => readTarball(await expand(bytes, { maxOutputLength: limit })),
    catch: (cause) =>
      cause instanceof ComponentError
        ? cause
        : cause instanceof RangeError
          ? componentError('limit-exceeded', 'The package tarball expands too far', { file })
          : componentError('input-failed', 'Malformed package tarball', { file, cause }),
  });
}

/** The verified files of one tarball; no metadata request, nothing written to disk. */
function tarball(options: NpmRegistryOptions, limits: NpmLimits, request: Request) {
  const { artifact, name, context } = request;
  const { pkg, version } = artifact;
  const failure = {
    code: 'input-failed',
    reason: 'Cannot download the tarball',
    file: name,
  } as const;
  return Effect.gen(function* () {
    const integrity = yield* attempt(failure, () => pinned(options, request));
    const bytes = yield* attempt(failure, async () => {
      const registry = options.registry ?? 'https://registry.npmjs.org';
      const basename = pkg.slice(pkg.indexOf('/') + 1);
      const url = under(registry, `${pkg}/-/${basename}-${version}.tgz`);
      const { headers } = options;
      const stream = await download({ url, file: name, context, headers, timing: limits.timing });
      return collect(stream, limits.tarballBytes);
    });
    if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== integrity)
      return yield* fail('input-failed', 'The tarball does not match its pinned integrity', {
        file: name,
      });
    return yield* unpack(bytes, limits.expandedBytes, name);
  });
}

/** `npmRegistry` with injectable bounds. */
export function npmSource(options: NpmRegistryOptions, limits = npmLimits): ComponentSource {
  type Files = Promise<ReadonlyMap<string, Buffer | null>>;
  // shortcut: a whole expanded tarball stays in memory for its operation; spool to disk if that hurts.
  const operations = new WeakMap<ComponentSourceContext, Map<string, Files>>();
  function filesOf(request: Request): Files {
    const { artifact, context } = request;
    const key = `${artifact.pkg}@${artifact.version}`;
    const tarballs = operations.get(context) ?? new Map<string, Files>();
    operations.set(context, tarballs);
    const known = tarballs.get(key);
    if (known) return known;
    const loading = run(tarball(options, limits, request), context.signal);
    tarballs.set(key, loading);
    void loading.catch(() => tarballs.delete(key));
    return loading;
  }
  return {
    fetch: async ({ name }, context) => {
      context.signal.throwIfAborted();
      const artifact = packageArtifact(name);
      const files = await filesOf({ artifact, name, context });
      context.signal.throwIfAborted();
      const bytes = files.get(artifact.path);
      if (!bytes) {
        const reason = bytes === null ? 'Links are not served' : 'The tarball has no such file';
        throw componentError('input-failed', reason, { file: name });
      }
      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      });
    },
  };
}

/** Files of exact npm packages, read from tarballs that match their pinned integrity. */
export function npmRegistry(options: NpmRegistryOptions): ComponentSource {
  return npmSource(options);
}
