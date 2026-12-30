import type { AddOptions } from 'tinfra/project';

export type ParsedAdd = Pick<AddOptions, 'path' | 'yes' | 'run'>;

const runFlag = '--run=';

/** The options of `tinfra add <path> [--yes] [--run=local|container]`, or undefined when they are not valid. */
export function parseAdd(args: readonly string[]): ParsedAdd | undefined {
  const paths = args.filter((arg) => !arg.startsWith('--'));
  const run = args.find((arg) => arg.startsWith(runFlag))?.slice(runFlag.length);
  const known = args.every(
    (arg) => !arg.startsWith('--') || arg === '--yes' || arg.startsWith(runFlag),
  );
  const [path] = paths;
  if (!known || path === undefined || paths.length !== 1) return undefined;
  if (run !== undefined && run !== 'local' && run !== 'container') return undefined;
  return { path, yes: args.includes('--yes'), ...(run === undefined ? {} : { run }) };
}
