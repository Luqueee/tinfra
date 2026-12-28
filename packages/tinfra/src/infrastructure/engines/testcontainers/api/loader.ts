import type { ContainerRuntime } from '../../../../runtime/resources/containers';
import type { TestcontainersLibrary } from './model';
import { createRuntime } from './runtime';

/** Loads the SDK on first use, so importing `tinfra` does not load it. */
async function loadLibrary(): Promise<TestcontainersLibrary> {
  try {
    return await import('testcontainers');
  } catch (cause) {
    throw new Error('Missing Tinfra dependency "testcontainers"; repair your Tinfra installation', {
      cause,
    });
  }
}

/** The runtime over the Testcontainers library, which is loaded only when it is used. */
export function createApiRuntime(): ContainerRuntime {
  return createRuntime(loadLibrary);
}
