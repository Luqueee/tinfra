import { realpath } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect } from 'effect';
import { openRegular } from '../format/files';
import { attempt, fail, run } from '../format/run';
import type { ComponentSource, ComponentSourceContext } from '../model';

function escapes(name: string) {
  return (
    isAbsolute(name) ||
    name.includes('\\') ||
    name.includes('\0') ||
    name.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  );
}

function stream(handle: FileHandle, signal: AbortSignal) {
  const read = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
    signal.throwIfAborted();
    const buffer = new Uint8Array(64 * 1024);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
    if (bytesRead > 0) return controller.enqueue(buffer.subarray(0, bytesRead));
    await handle.close();
    controller.close();
  };
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        await read(controller).catch(async (error: unknown) => {
          await handle.close();
          throw error;
        });
      },
      async cancel() {
        await handle.close();
      },
    },
    { highWaterMark: 0 },
  );
}

function openInside(root: string | URL, name: string, context: ComponentSourceContext) {
  const failure = {
    code: 'input-failed',
    reason: 'Cannot read the local artifact',
    file: name,
  } as const;
  return Effect.gen(function* () {
    if (escapes(name))
      return yield* fail('input-failed', 'Artifact escapes the source root', { file: name });
    const base = yield* attempt(failure, () =>
      realpath(root instanceof URL ? fileURLToPath(root) : resolve(context.cwd, root)),
    );
    const real = yield* attempt(failure, () => realpath(join(base, name)));
    if (!real.startsWith(base.endsWith(sep) ? base : base + sep))
      return yield* fail('input-failed', 'Artifact escapes the source root', { file: name });
    const { handle } = yield* attempt(failure, () => openRegular(real));
    return stream(handle, context.signal);
  });
}

/** Files below `root` (default `.`); relative roots resolve against the operation's `cwd`. */
export function localFiles(root: string | URL = '.'): ComponentSource {
  return {
    local: true,
    fetch: (artifact, context) => run(openInside(root, artifact.name, context), context.signal),
  };
}
