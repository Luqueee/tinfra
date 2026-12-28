import { ok } from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { Effect } from 'effect';
import { readPacked } from '../format/archive';
import type { ComponentManifest, ComponentRuntime } from '../model';
import { loadFailure } from './launch';
import type { ComponentConformanceCheck, ComponentConformanceOptions } from './model';

const read = (descriptor: string) =>
  Effect.runPromise(Effect.promise((signal) => readPacked(descriptor, signal)));

function licensed(manifest: ComponentManifest, files: ReadonlyMap<string, Uint8Array>) {
  for (const { license, notices } of [manifest, ...manifest.packages]) {
    ok(license.length > 0, `Component "${manifest.id}" has content without a license`);
    ok(notices.length > 0, `Component "${manifest.id}" has content without a notice`);
    for (const notice of notices)
      ok(files.get(notice)?.length, `Component "${manifest.id}" misses the notice "${notice}"`);
  }
}

async function loads(
  runtime: ComponentRuntime,
  options: ComponentConformanceOptions,
  parent: string,
): Promise<void> {
  const { manifest, files } = await read(options.descriptor);
  const { entry, runtimes = ['node', 'bun'] } = manifest;
  if (entry === undefined || !runtimes.includes(runtime)) return;
  const failure = await Effect.runPromise(
    loadFailure({
      files,
      entry,
      runtime,
      parent,
      executable: options.runtimes?.[runtime],
      timeoutMs: options.timeoutMs ?? 30_000,
    }),
  );
  ok(
    failure === undefined,
    `The entry "${entry}" of component "${manifest.id}" did not load on ${runtime}: ${failure}`,
  );
}

/** The checks with the directory components are extracted under, which the tests replace. */
export const packedChecks = (
  options: ComponentConformanceOptions,
  parent: string,
): readonly ComponentConformanceCheck[] => [
  {
    name: 'archive and files match the descriptor',
    run: async () => {
      await read(options.descriptor);
    },
  },
  {
    name: 'licences and notices are present',
    run: async () => {
      const { manifest, files } = await read(options.descriptor);
      licensed(manifest, files);
    },
  },
  ...(['node', 'bun'] as const).map((runtime) => ({
    name: `loads on ${runtime}, when the component declares it`,
    run: () => loads(runtime, options, parent),
  })),
];

/** The checks every packed component passes; each load runs the component's code. */
export const runComponentConformance = (
  options: ComponentConformanceOptions,
): readonly ComponentConformanceCheck[] => packedChecks(options, tmpdir());
