import { cache, components } from 'tinfra/project';
import type { CacheCleanup, CacheEntry, ComponentEvent } from 'tinfra/project';
import { log } from '../../report';
import { onlyFlag, onlyOf, usage, valueFlag } from '../options';

type Run = (rest: readonly string[], signal: AbortSignal) => Promise<void>;

const name = ({ id, version, identity }: CacheEntry) =>
  id === undefined || version === undefined ? identity : `${id}@${version} ${identity}`;

const size = ({ files, bytes }: { files: number; bytes: number }) =>
  `(${files} files, ${bytes} bytes)`;

function only(rest: readonly string[], count: number): readonly string[] {
  if (rest.length !== count || rest.some((argument) => argument.startsWith('-')))
    throw new Error(usage);
  return rest;
}

function progress({ type, id, file }: ComponentEvent): void {
  if (type === 'fetching') log.info(`Fetching ${id} ${file}`);
  if (type === 'waiting') log.info(`Waiting for another process to finish ${id}`);
}

function cleanup({ removed, skipped }: CacheCleanup): void {
  for (const identity of removed) log.success(`Removed ${identity}`);
  for (const { identity, reason } of skipped) log.warn(`Kept ${identity}: ${reason}`);
  if (removed.length === 0 && skipped.length === 0) log.info('Nothing to remove');
}

/** The components a file exports, or else those of the project's bindings. */
async function declared(rest: readonly string[], signal: AbortSignal) {
  const bindings = onlyOf(rest);
  const files = rest.filter((argument) => !argument.startsWith(onlyFlag));
  only(files, Math.min(files.length, 1));
  const [file] = files;
  if (file === undefined)
    return components.project({ signal, ...(bindings === undefined ? {} : { bindings }) });
  if (bindings !== undefined) throw new Error(usage);
  return components.load({ file, signal });
}

const actions: Readonly<Record<string, Run>> = {
  pull: async (rest, signal) => {
    const offline = rest.includes('--offline');
    const declaredComponents = await declared(
      rest.filter((argument) => argument !== '--offline'),
      signal,
    );
    if (declaredComponents.length === 0) log.info('No components to pull');
    const options = { components: declaredComponents, offline, signal, onEvent: progress };
    for (const pulled of await cache.pull(options)) {
      const state = pulled.cached ? 'Cached' : 'Installed';
      log.success(`${state} ${name(pulled)} ${size(pulled)} ${pulled.directory}`);
    }
  },
  list: async (rest, signal) => {
    only(rest, 0);
    const entries = await cache.list({ signal });
    if (entries.length === 0) log.info('The cache is empty');
    for (const entry of entries) {
      const used = entry.lastUsed ? ` last used ${entry.lastUsed.toISOString()}` : '';
      log.info(`${name(entry)} ${size(entry)}${used} ${entry.directory}`);
    }
  },
  verify: async (rest, signal) => {
    only(rest, 0);
    const checks = await cache.verify({ signal });
    for (const check of checks)
      if (check.valid) log.success(`Valid ${name(check)}`);
      else log.warn(`Invalid ${name(check)}: ${check.reason}`);
    const invalid = checks.filter((check) => !check.valid).length;
    if (invalid > 0) throw new Error(`${invalid} invalid cache entries`);
    if (checks.length === 0) log.info('The cache is empty');
  },
  remove: async (rest, signal) => {
    const [component = ''] = only(rest, 1);
    cleanup(await cache.remove({ component, signal }));
  },
  prune: async (rest, signal) => {
    const older = valueFlag(rest, '--older-than');
    only(
      rest.filter((_, index) => !older.consumed.has(index)),
      0,
    );
    if (older.value === undefined || !/^\d+(\.\d+)?$/.test(older.value)) throw new Error(usage);
    cleanup(await cache.prune({ olderThanDays: Number(older.value), signal }));
  },
};

/** `tinfra cache <action>`: the SDK `cache` operation of the same name. */
export async function cacheCommand(args: readonly string[], signal: AbortSignal): Promise<void> {
  const [action = '', ...rest] = args;
  const run = Object.hasOwn(actions, action) ? actions[action] : undefined;
  if (!run) throw new Error(usage);
  await run(rest, signal);
}
