import type * as MicrosandboxSdk from 'microsandbox';

export type Sdk = typeof MicrosandboxSdk;

/** Marks the microVMs this runtime starts, to find any a crash left behind. */
export const namePrefix = 'tinfra-';

export async function loadSdk(): Promise<Sdk> {
  try {
    // The optional SDK must not be loaded when importing the workspaces package.
    return await import('microsandbox');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND')
      throw new Error('Missing optional dependency "microsandbox"; install version 0.8.7', {
        cause: error,
      });
    throw error;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'sandboxNotFound';
}

async function find({ Sandbox }: Sdk, name: string) {
  try {
    return await Sandbox.get(name);
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

/** Stops and removes a microVM if it exists, then confirms that it is gone. */
export async function removeSandbox(sdk: Sdk, name: string, timeoutMs: number): Promise<void> {
  const sandbox = await find(sdk, name);
  if (!sandbox) return;
  await sandbox.destroy({ force: true, timeoutMs });
  if (await find(sdk, name)) throw new Error(`Could not confirm the removal of microVM "${name}"`);
}
