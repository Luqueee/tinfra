import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { Effect } from 'effect';
import { conformance } from 'tinfra/adapters';
import type { Component } from 'tinfra/adapters';
import { components } from 'tinfra/project';
import { compile, temporary } from './recipe';

type PackedComponent = Awaited<ReturnType<typeof components.pack>>[number];

/** The one component `<directory>/components.ts`, or `.mjs`, declares. */
async function declared(directory: string, signal?: AbortSignal): Promise<readonly Component[]> {
  const file = (await Bun.file(join(directory, 'components.ts')).exists())
    ? 'components.ts'
    : 'components.mjs';
  const found = await components.load({ file, cwd: directory, ...(signal ? { signal } : {}) });
  if (found.length !== 1) throw new Error(`${file} must declare exactly one component`);
  return found;
}

/** `build`, `verify`, `pack` and every conformance check of the packed archive. */
async function packChecked(
  directory: string,
  output: string,
  signal?: AbortSignal,
): Promise<PackedComponent> {
  const options = {
    components: await declared(directory, signal),
    cwd: directory,
    output,
    ...(signal ? { signal } : {}),
  };
  await components.build(options);
  await components.verify(options);
  const [packed] = await components.pack(options);
  if (!packed) throw new Error('Nothing was packed');
  for (const check of conformance.component({ descriptor: packed.descriptor })) await check.run();
  return packed;
}

/**
 * Turns the component in `directory` into what a release holds: `<id>-<version>.tgz` and
 * `<id>-<version>.json`, and nothing else, in `out`.
 */
export async function prepareRelease(
  directory: string,
  out: string,
  signal?: AbortSignal,
): Promise<PackedComponent> {
  const root = resolve(directory);
  await mkdir(out, { recursive: true });
  if ((await readdir(out)).length > 0) throw new Error(`${out} is not empty`);
  await compile(root, signal);
  const program = Effect.gen(function* () {
    const work = yield* temporary('tinfra-release-');
    return yield* Effect.promise(async () => {
      const packed = await packChecked(root, work, signal);
      for (const file of [packed.archive, packed.descriptor])
        await copyFile(file, join(out, basename(file)));
      return packed;
    });
  });
  return Effect.runPromise(Effect.scoped(program), signal ? { signal } : {});
}
