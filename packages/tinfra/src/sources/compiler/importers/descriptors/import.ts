import { createHash } from 'node:crypto';
import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { fromBinary } from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import { Effect } from 'effect';
import type { PortableRpcContract } from '../../../../protocols/contracts/rpc';
import { DescriptorImportError, DescriptorImportFailure } from './errors';
import { convertDescriptors } from './convert';

export interface DescriptorImportOptions {
  readonly roots: readonly string[];
  readonly methods?: readonly string[];
}
const maxBytes = 1_048_576;

const attempt = <T>(run: () => Promise<T>) =>
  Effect.tryPromise({ try: run, catch: (cause) => cause });

async function resolveSource(path: string, roots: readonly string[]) {
  if (!roots.length) throw new Error('At least one explicit source root is required');
  if (/^[a-z][a-z\d+.-]*:/i.test(path)) throw new Error(`Only local paths are allowed: ${path}`);
  const canonical = await realpath(path);
  const resolvedRoots = await Promise.all(roots.map((root) => realpath(root)));
  const index = resolvedRoots.findIndex((root) => {
    const part = relative(root, canonical);
    return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part);
  });
  if (index < 0) throw new Error(`Descriptor outside permitted roots: ${path}`);
  const root = resolvedRoots[index];
  if (root === undefined) throw new Error('Source root disappeared');
  return { canonical, index, root };
}

function readSource(path: string, roots: readonly string[]) {
  return Effect.scoped(
    Effect.gen(function* () {
      const { canonical, index, root } = yield* attempt(() => resolveSource(path, roots));
      const file = yield* Effect.acquireRelease(
        attempt(() => open(canonical, 'r')),
        (opened) => attempt(() => opened.close()).pipe(Effect.catch(() => Effect.void)),
      );
      const bytes = yield* attempt(async () => {
        const info = await file.stat({ bigint: true });
        const current = await realpath(canonical);
        const currentInfo = await stat(current, { bigint: true });
        if (current !== canonical || currentInfo.dev !== info.dev || currentInfo.ino !== info.ino)
          throw new Error(`Descriptor changed while opening: ${path}`);
        if (!info.isFile() || info.size > BigInt(maxBytes))
          throw new Error(`Invalid or oversized descriptor: ${path}`);
        let buffer = Buffer.allocUnsafe(
          Math.min(maxBytes + 1, Math.max(Number(info.size) + 1, 1024)),
        );
        let size = 0;
        while (size < maxBytes + 1) {
          if (size === buffer.length) {
            const larger = Buffer.allocUnsafe(Math.min(maxBytes + 1, buffer.length * 2));
            buffer.copy(larger);
            buffer = larger;
          }
          const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
          if (bytesRead === 0) break;
          size += bytesRead;
        }
        if (size > maxBytes) throw new Error(`Oversized descriptor: ${path}`);
        return buffer.subarray(0, size);
      });
      return {
        bytes,
        source: {
          id: `root${index}/${relative(root, canonical).split(sep).join('/')}`,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        },
      };
    }),
  );
}

const descriptorImporter = {
  id: 'tinfra.descriptor-set',
  version: '1',
  sourceFormat: 'protobuf-file-descriptor-set',
  requiredCapabilities: ['filesystem.read'],
  load: (options: DescriptorImportOptions & { readonly path: string }) =>
    readSource(options.path, options.roots).pipe(
      Effect.flatMap(({ bytes, source }) =>
        Effect.try({
          try: () => {
            const set = fromBinary(FileDescriptorSetSchema, bytes);
            return { contract: convertDescriptors(set, source, options.methods), diagnostics: [] };
          },
          catch: (cause) => cause,
        }),
      ),
      Effect.mapError(
        (cause) =>
          new DescriptorImportFailure({
            message: cause instanceof Error ? cause.message : 'Descriptor import failed',
            cause,
          }),
      ),
    ),
};

export function importDescriptorSet(
  path: string,
  options: DescriptorImportOptions,
): Promise<PortableRpcContract> {
  return Effect.runPromise(
    descriptorImporter.load({ ...options, path }).pipe(
      Effect.map((result) => result.contract),
      Effect.mapError((error) => new DescriptorImportError(error.message, error.cause)),
    ),
  );
}
