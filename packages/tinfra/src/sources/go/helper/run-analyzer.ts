import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GoSourceOptions } from './model';
import { resolveGoAnalyzer } from './resolve-analyzer';
import { runWasmAnalyzer } from './wasm/analyzer';

const execute = promisify(execFile);

export async function runAnalyzer(
  framework: string,
  input: GoSourceOptions,
  signal: AbortSignal,
  makeError: (message: string, cause: unknown) => Error,
): Promise<string> {
  const args = [
    framework,
    input.root,
    ...input.operations.flatMap(({ id, method, path }) => [id, method ?? 'POST', path]),
  ];
  try {
    if (input.analyzer === undefined)
      return await runWasmAnalyzer({ framework, root: input.root, args }, signal);
    const { stdout } = await execute(resolveGoAnalyzer(input.analyzer), args, {
      signal,
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return stdout;
  } catch (cause) {
    const stderr =
      cause instanceof Error && 'stderr' in cause && typeof cause.stderr === 'string'
        ? cause.stderr.trim()
        : '';
    throw makeError(
      stderr ||
        (cause instanceof Error
          ? cause.message
          : `${framework[0]?.toUpperCase()}${framework.slice(1)} analyzer process failed`),
      cause,
    );
  }
}
