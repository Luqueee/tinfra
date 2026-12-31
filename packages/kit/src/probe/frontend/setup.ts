import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { StartPlan } from 'tinfra/codegen';
import { Effect, Result } from 'effect';
import { ProjectError } from 'tinfra/project';
import type { ServiceSpec } from 'tinfra/project';

const inside = (value: string) =>
  value === '' || (!isAbsolute(value) && value !== '..' && !value.startsWith(`..${sep}`));
const escaped = () =>
  new ProjectError(
    'path_escape',
    'Service cwd leaves the project',
    'Choose a working directory inside the project',
  );
const readRealpath = (file: string) =>
  Effect.tryPromise({
    try: () => realpath(file),
    catch: (cause) =>
      new ProjectError(
        'cwd_unavailable',
        'Cannot resolve the project or service working directory',
        'Ensure both directories exist and are accessible',
        { cause },
      ),
  });

function projectCwd(cwd: string, projectRoot: string) {
  const root = resolve(projectRoot);
  const target = resolve(root, cwd);
  const path = relative(root, target);
  return Effect.gen(function* () {
    if (!inside(path)) return yield* Effect.fail(escaped());
    const [realRoot, realTarget] = yield* Effect.all([
      readRealpath(root),
      readRealpath(target),
    ] as const);
    if (!inside(relative(realRoot, realTarget))) return yield* Effect.fail(escaped());
    return path || '.';
  });
}

export async function checkedCwd(
  cwd: string,
  projectRoot: string,
  signal?: AbortSignal,
): Promise<string> {
  const result = await Effect.runPromise(Effect.result(projectCwd(cwd, projectRoot)), { signal });
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

/**
 * Converts a fixed-port start plan without running it. Both directories must exist; a cwd
 * outside the project, including through a symlink, is rejected. Pass `signal` to cancel.
 */
export async function serviceFromStartPlan(
  start: StartPlan,
  projectRoot: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<ServiceSpec> {
  const cwd = await checkedCwd(start.cwd, projectRoot, options.signal);
  return {
    cwd,
    command: start.command,
    env: start.env,
    listen: { port: start.port.value },
    ready:
      start.readiness.type === 'http'
        ? { type: 'http', path: start.readiness.path ?? '/' }
        : { type: 'tcp' },
  };
}
