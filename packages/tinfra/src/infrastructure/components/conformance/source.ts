import { ok, rejects } from 'node:assert/strict';
import { Effect, Option } from 'effect';
import type { ComponentArtifact, ComponentSource } from '../model';
import type { ComponentConformanceCheck, ComponentSourceConformanceOptions } from './model';

type Reader = ReadableStreamDefaultReader<Uint8Array>;

async function collect(reader: Reader): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for (let part = await reader.read(); !part.done; part = await reader.read())
    chunks.push(part.value);
  return Buffer.concat(chunks);
}

/** Reads on after an abort: the stream may end or error, both are fine. */
async function drain(reader: Reader): Promise<void> {
  try {
    await collect(reader);
    await reader.cancel();
  } catch {
    // The abort surfaced as a stream error.
  }
}

/** The checks with the bound of the abort check, which the tests shorten. */
export function sourceChecks(
  source: ComponentSource,
  options: ComponentSourceConformanceOptions,
  settleMs: number,
): readonly ComponentConformanceCheck[] {
  const { artifact, bytes, missing, cwd = process.cwd() } = options;
  const fetch = (target: ComponentArtifact, signal = new AbortController().signal) =>
    source.fetch(target, { cwd, signal });
  const read = async (target: ComponentArtifact, signal?: AbortSignal) =>
    collect((await fetch(target, signal)).getReader());
  const exact = async () =>
    ok((await read(artifact)).equals(bytes), `The source did not return "${artifact.name}" as is`);
  return [
    { name: 'returns the exact bytes of an artifact', run: exact },
    {
      name: 'returns the same bytes twice',
      run: async () => {
        await exact();
        await exact();
      },
    },
    {
      name: 'rejects a missing artifact',
      run: () => rejects(read(missing), `The source served the missing "${missing.name}"`),
    },
    {
      name: 'rejects when the signal is already aborted',
      run: () =>
        rejects(read(artifact, AbortSignal.abort()), 'The source ignored an aborted signal'),
    },
    {
      name: 'does not hang when aborted after the first read',
      run: async () => {
        const controller = new AbortController();
        const reader = (await fetch(artifact, controller.signal)).getReader();
        await reader.read();
        controller.abort();
        const settled = await Effect.runPromise(
          Effect.promise(() => drain(reader)).pipe(Effect.timeoutOption(settleMs)),
        );
        ok(Option.isSome(settled), 'The stream neither ended nor errored after the abort');
      },
    },
  ];
}

/** The checks every `ComponentSource` passes. */
export const runComponentSourceConformance = (
  source: ComponentSource,
  options: ComponentSourceConformanceOptions,
): readonly ComponentConformanceCheck[] => sourceChecks(source, options, 5000);
