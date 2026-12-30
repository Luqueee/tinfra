import { isAbsolute, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import type { ContainerSpec } from '../resources/containers';
import type { ContainerOptions } from './container-options';

type HostOptions = Pick<
  ContainerOptions,
  'binds' | 'volumes' | 'network' | 'hostPort' | 'capAdd' | 'capDrop' | 'stopTimeout'
>;

const capability = /^(?!CAP_)[A-Z][A-Z0-9_]*$/;

function absolute(path: string, what: string): void {
  if (!path.startsWith('/') || path.includes(':'))
    throw new Error(`${what} "${path}" must be an absolute path without ":"`);
}

function checkNetwork(options: HostOptions): void {
  if (options.network !== undefined && options.network !== 'host')
    throw new Error(`Unsupported network "${String(options.network)}": only "host"`);
  if (options.network === 'host' && options.hostPort !== undefined)
    throw new Error('hostPort cannot be used with network "host": port is already the host port');
}

function checkCapabilities(flag: string, names: readonly string[] | undefined): void {
  for (const name of names ?? [])
    if (!capability.test(name))
      throw new Error(
        `${flag} "${name}" must be a capability name without "CAP_", such as SYS_ADMIN`,
      );
}

function checkMounts(options: HostOptions): void {
  const targets = [...(options.volumes ?? [])];
  for (const path of targets) absolute(path, 'Volume path');
  for (const [host, target] of Object.entries(options.binds ?? {})) {
    if (host === '') throw new Error('A bind needs a host path');
    const path = target.replace(/:ro$/, '');
    absolute(path, 'Bind container path');
    targets.push(path);
  }
  const clash = targets.find((path, index) => targets.indexOf(path) !== index);
  if (clash) throw new Error(`Container path "${clash}" is mounted twice`);
}

/** Rejects what no engine should be asked to run: the same message whichever engine is used. */
export function checkHostOptions(options: HostOptions): void {
  checkNetwork(options);
  checkCapabilities('capAdd', options.capAdd);
  checkCapabilities('capDrop', options.capDrop);
  const { stopTimeout } = options;
  if (stopTimeout !== undefined && (!Number.isInteger(stopTimeout) || stopTimeout < 0))
    throw new Error(`stopTimeout ${stopTimeout} must be an integer of seconds from 0`);
  checkMounts(options);
}

/** Binds with the host path made absolute; a relative one is resolved against the working directory. */
export async function resolveBinds(
  binds: ContainerOptions['binds'],
): Promise<ContainerSpec['binds']> {
  if (binds === undefined) return undefined;
  const resolved: Record<string, string> = {};
  for (const [host, target] of Object.entries(binds)) {
    const path = isAbsolute(host) ? host : resolve(host);
    // Docker creates a missing source as a root-owned directory, hiding the typo behind a start.
    await stat(path).catch(() => {
      throw new Error(`Bind host path ${path} does not exist`);
    });
    resolved[path] = target;
  }
  return resolved;
}
