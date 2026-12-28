import { join } from 'node:path';
import { Effect } from 'effect';
import { temporary } from '../../src/components';

/** Runs `use` in a directory that goes away afterwards. */
export const inTemporary = (use: (directory: string) => Promise<void>) =>
  Effect.runPromise(
    Effect.scoped(
      temporary('tinfra-component-test-').pipe(
        Effect.flatMap((directory) => Effect.promise(() => use(directory))),
      ),
    ),
  );

/** A recipe whose compiler is the running Bun: `compile.js` is the only step. */
export async function writeComponent(
  directory: string,
  compiler: string,
  recipe: Record<string, unknown> = {},
): Promise<void> {
  await Bun.write(join(directory, 'compile.js'), compiler);
  await Bun.write(
    join(directory, 'recipe.json'),
    JSON.stringify({
      toolchain: [{ run: [process.execPath, '--version'], prints: Bun.version }],
      env: {},
      steps: [[process.execPath, 'compile.js']],
      output: 'build',
      ...recipe,
    }),
  );
}
