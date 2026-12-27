import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Effect } from 'effect';
import { EmbeddedError } from './errors';
import type { Entry } from './manifest';

/** Reads one asset and verifies its size and digest; the bytes are never cached. */
export const readAsset = (entry: Entry) =>
  Effect.gen(function* () {
    const bytes = yield* Effect.tryPromise({
      try: (signal) => readFile(entry.url, { signal }),
      catch: (cause) =>
        new EmbeddedError({
          reason: 'read',
          assetId: entry.id,
          message: `Cannot read embedded asset "${entry.id}"`,
          cause,
        }),
    });
    if (
      bytes.byteLength !== entry.size ||
      createHash('sha256').update(bytes).digest('hex') !== entry.sha256
    ) {
      return yield* new EmbeddedError({
        reason: 'integrity',
        assetId: entry.id,
        message: `Embedded asset "${entry.id}" does not match its manifest size and SHA-256`,
      });
    }
    return bytes;
  });

export const decodeAsset = <A>(assetId: string, decode: () => A) =>
  Effect.try({
    try: decode,
    catch: (cause) =>
      new EmbeddedError({
        reason: 'decode',
        assetId,
        message: `Cannot decode embedded asset "${assetId}"`,
        cause,
      }),
  });
