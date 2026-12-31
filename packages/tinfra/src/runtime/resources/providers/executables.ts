import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, resolve } from 'node:path';
import type { Input, Requirement } from '..';

const windows = process.platform === 'win32';

function runnable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Whether `bin` is a path, or a name to look up in `path`; relative ones start from `cwd`, as for the child. */
function found(bin: string, cwd: string, path: string): boolean {
  const extensions = windows ? (process.env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').split(';') : [];
  const names = [bin, ...extensions.filter(Boolean).map((extension) => bin + extension)];
  const isPath = bin.includes('/') || (windows && bin.includes('\\'));
  const dirs = isPath ? [''] : path.split(delimiter).map((dir) => dir || '.');
  return dirs.some((dir) => names.some((name) => runnable(resolve(cwd, dir, name))));
}

/**
 * The executables of `requires` that are not on the `PATH` a process with `env` would get: its own
 * `PATH` when that is a literal string, else this process's. A `PATH` computed from other resources
 * is not known before they start, so this process's is used for it.
 */
export function lacking(
  requires: readonly Requirement[],
  cwd: string,
  env: Readonly<Record<string, Input>> | undefined,
): readonly Requirement[] {
  const own = Object.entries(env ?? {}).find(
    ([name]) => name === 'PATH' || (windows && name.toUpperCase() === 'PATH'),
  )?.[1];
  const path = typeof own === 'string' ? own : (process.env['PATH'] ?? '');
  return requires.filter(({ bin }) => !found(bin, cwd, path));
}
