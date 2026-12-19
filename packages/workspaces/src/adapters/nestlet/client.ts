import { readFile } from 'node:fs/promises';
import type * as NestletSdk from 'nestlet';
import type { NestletClientOptions } from 'nestlet';
import { NestletCapabilityError } from './spec';

/** The host description: executable, assets and images, as the Nestlet client takes it. */
type NestletHost = Extract<NestletClientOptions, { host: unknown }>['host'];

function isHost(value: unknown): value is NestletHost {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['executable', 'backend', 'images', 'system'].every((field) => field in value)
  );
}

export async function resolveOptions(
  source: NestletClientOptions | string,
): Promise<NestletClientOptions> {
  if (typeof source !== 'string') return source;
  const host: unknown = JSON.parse(await readFile(source, 'utf8'));
  // The client validates every asset and image path when the host starts.
  if (!isHost(host)) throw new Error(`Invalid Nestlet host file "${source}"`);
  return { host };
}

export type Sdk = typeof NestletSdk;
export type Machines = ReturnType<Sdk['createNestletClient']>['machines'];
export type Machine = Awaited<ReturnType<Machines['createMachine']>>;

export async function loadSdk(): Promise<Sdk> {
  try {
    // The optional client must not be loaded when importing the workspaces package.
    return await import('nestlet');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND')
      throw new Error('Missing optional dependency "nestlet"; install version 0.3.0', {
        cause: error,
      });
    throw error;
  }
}

export async function requireCapabilities(machines: Machines): Promise<void> {
  const capabilities = await machines.negotiate();
  if (!capabilities.natNetwork) throw new NestletCapabilityError('nat');
  if (!capabilities.tcpForward) throw new NestletCapabilityError('tcp_forward');
}
