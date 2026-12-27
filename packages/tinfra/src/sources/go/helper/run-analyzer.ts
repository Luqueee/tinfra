import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GoSourceOptions } from './model';
import { resolveGoAnalyzer } from './resolve-analyzer';
import { analysisLimit, goLimit, runWasmAnalyzer } from './wasm/analyzer';
import { title } from './wasm/errors';

// The executable runs `go list` itself, so its two steps share one limit.
const executableLimit = goLimit + analysisLimit;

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
    const { stdout } = await promisify(execFile)(resolveGoAnalyzer(input.analyzer), args, {
      signal,
      encoding: 'utf8',
      timeout: executableLimit,
      maxBuffer: 4 * 1024 * 1024,
    });
    return stdout;
  } catch (cause) {
    throw makeError(failure(framework, signal, cause), cause);
  }
}

function failure(framework: string, signal: AbortSignal, cause: unknown): string {
  if (!(cause instanceof Error)) return `${title(framework)} analyzer process failed`;
  // `execFile` marks a child it killed itself: at the time limit, or when aborted.
  if ('killed' in cause && cause.killed === true && !signal.aborted)
    return `${title(framework)} analyzer executable timed out: go list, which compiles the dependencies, and analyzing the sources together exceeded ${executableLimit / 1000} seconds`;
  const stderr = 'stderr' in cause && typeof cause.stderr === 'string' ? cause.stderr.trim() : '';
  return stderr || cause.message;
}
