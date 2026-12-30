import type { TestOptions } from 'tinfra/project';
import { terminal } from '../add';

export const usage =
  'Usage: tinfra [--verbose] <create demo|add <path> [--yes] [--run=local|container]|discover-web|generate [name] [--type web] [--output <path>] [--check]|test [--runner=vitest|node:test|bun:test] [--only=<binding>,...] [--generate] [--type web] [--output <path>] [--logs <dir> [--keep-logs <n>] [--redact <NAME>,...]] [file...]|component <lock|build|verify|pack> <file> [--output <dir>]|cache <pull [<file>|--only=<binding>,...] [--offline]|list|verify|remove <digest|id@version>|prune --older-than <days>>|doctor [--only=<binding>,...]|introspect <name> [--check]|compose <name> <file>... [--output <path>] [--check]|clean>';

/** Whether the user asked for help: `--help` or `-h` anywhere. Nothing is started for it. */
export const wantsHelp = (args: readonly string[]) =>
  args.some((argument) => argument === '--help' || argument === '-h');

export type CommandOptions = TestOptions;

type WebBindingMetadata = Parameters<NonNullable<CommandOptions['onWebConsent']>>[1];
type ConsentNotice = Parameters<NonNullable<CommandOptions['onWebConsent']>>[2];
export function askWebConsent(
  name: string,
  metadata: WebBindingMetadata,
  notice: ConsentNotice,
): Promise<boolean> {
  if ([name, metadata.cwd, String(metadata.port), notice.target].some(metadata.containsProtected))
    throw new Error('Live observation cannot safely disclose its configured target for consent.');
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw new Error(
      'Live web observation needs explicit terminal consent; no service or browser was started.',
    );
  return terminal(
    [
      `Live observation will start service "${name}".`,
      `Command: ${JSON.stringify(metadata.command)}`,
      'Protected command arguments are hidden; execution uses the original arguments.',
      `Working directory: ${metadata.cwd}`,
      `Fixed port: ${metadata.port}`,
      `Target: ${notice.target}`,
      `Deadline and limits: ${JSON.stringify(notice.limits)}`,
      `Effects and privacy: ${notice.risks}`,
      `Coverage: ${notice.coverage}`,
      'The service inherits this process environment and its credentials; configured values are not shown.',
      'Type "yes" to allow; anything else declines.',
    ].join('\n'),
  ).then((answer) => answer.trim() === 'yes');
}

export const onlyFlag = '--only=';

/** The bindings of `--only=<binding>,...`, if given. */
export function onlyOf(rest: readonly string[]) {
  const flag = rest.find((argument) => argument.startsWith(onlyFlag));
  const only = flag?.slice(onlyFlag.length).split(',');
  if (only?.some((name) => name === '')) throw new Error(usage);
  return only;
}

const defaultKeep = 10;

export function valueFlag(rest: readonly string[], name: string) {
  const indexes = rest.flatMap((argument, index) =>
    argument === name || argument.startsWith(`${name}=`) ? [index] : [],
  );
  if (indexes.length > 1) throw new Error(usage);
  const index = indexes[0];
  if (index === undefined) return { value: undefined, consumed: new Set<number>() };
  const argument = rest[index] ?? '';
  const equals = argument.indexOf('=');
  const value = equals >= 0 ? argument.slice(equals + 1) : rest[index + 1];
  if (value === undefined || value === '' || value.startsWith('--')) throw new Error(usage);
  return {
    value,
    consumed: new Set(equals >= 0 ? [index] : [index, index + 1]),
  };
}

const envName = /^[A-Za-z_]\w*$/;

/** The names of `--redact <NAME>,...`; each must be an environment variable name. */
function redactNames(rest: readonly string[]) {
  const redact = valueFlag(rest, '--redact');
  const names = redact.value?.split(',');
  if (names?.some((name) => !envName.test(name))) throw new Error(usage);
  return { names, consumed: redact.consumed };
}

/** `--logs <dir>` with `--keep-logs <n>` and `--redact <NAME>,...`, which are only valid next to it. */
export function logsOf(rest: readonly string[]) {
  const dir = valueFlag(rest, '--logs');
  const keep = valueFlag(rest, '--keep-logs');
  const redact = redactNames(rest);
  const nextToLogs = dir.value !== undefined || (keep.value === undefined && !redact.names);
  if (!nextToLogs || (keep.value !== undefined && !/^[1-9]\d*$/.test(keep.value)))
    throw new Error(usage);
  return {
    value:
      dir.value === undefined
        ? undefined
        : {
            dir: dir.value,
            keep: Number(keep.value ?? defaultKeep),
            ...(redact.names ? { redact: redact.names } : {}),
          },
    consumed: new Set([...dir.consumed, ...keep.consumed, ...redact.consumed]),
  };
}
