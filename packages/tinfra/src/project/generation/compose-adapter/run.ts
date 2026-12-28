import { resolve } from 'node:path';
import { compose } from './compose';

/**
 * Reads Compose files without starting anything and writes the typed outline of their services to
 * `<output>/<name>/infra.ts` (`tinfra compose <name> <file>...`); the default output is `.tinfra`.
 * This standalone command does not load `tinfra.config.ts`.
 */
export async function composeInfra(options: {
  readonly cwd?: string;
  readonly name: string;
  readonly files: readonly string[];
  readonly check: boolean;
  readonly output?: string;
  readonly signal?: AbortSignal;
}): Promise<string> {
  const signal = options.signal ?? new AbortController().signal;
  signal.throwIfAborted();
  const { resolveOutputRoot, safeProjectOutputs } = await import('../../config');
  const cwd = resolve(options.cwd ?? process.cwd());
  const outputRoot = await resolveOutputRoot(cwd, options.output);
  const plan = await compose(options.files, { cwd, name: options.name }).generator.plan({
    cwd,
    outputRoot,
    signal,
  });
  await safeProjectOutputs(cwd, plan.outputs);
  const [output] = plan.outputs;
  if (output === undefined) throw new Error('Compose generation did not plan an infra output');
  const path = resolve(cwd, output);
  if (options.check) {
    if (plan.stale.length)
      throw new Error(
        `${path} is out of date. Run tinfra compose ${options.name} <file>...${options.output === undefined ? '' : ` --output ${options.output}`}.`,
      );
    return path;
  }
  signal.throwIfAborted();
  await plan.write();
  return path;
}
