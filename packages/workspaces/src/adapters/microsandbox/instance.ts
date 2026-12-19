import { randomUUID } from 'node:crypto';
import { discard, freeLoopbackPort } from '../../core/port';
import type { WorkspaceInstance } from '../../core/port';
import type { Sdk } from './client';
import { namePrefix } from './spec';
import type { MicrosandboxWorkspace } from './spec';

export type Remove = (name: string) => Promise<void>;

function builderFor(sdk: Sdk, name: string, spec: MicrosandboxWorkspace, hostPort: number) {
  const { image, port, command, env, cpus, memoryMiB } = spec;
  const builder = sdk.Sandbox.builder(name).image(image).portBind('127.0.0.1', hostPort, port);
  if (command?.length) builder.cmd([...command]);
  if (env) builder.envs({ ...env });
  if (cpus !== undefined) builder.cpus(cpus);
  if (memoryMiB !== undefined) builder.memory(memoryMiB);
  return builder;
}

/** Creates the microVM; an abort cancels the creation, whose leftovers the caller removes. */
async function create(builder: ReturnType<typeof builderFor>, signal: AbortSignal) {
  const creation = await builder.createWithProgress();
  const cancel = () => creation.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await creation.awaitSandbox();
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

function watch(name: string, ended: Promise<unknown>): Promise<never> {
  const failed = ended.then(
    () => {
      throw new Error(`The microVM "${name}" stopped while the workspace was held`);
    },
    (cause: unknown) => {
      throw new Error(`The microVM "${name}" failed while the workspace was held`, { cause });
    },
  );
  // Consumers may never read it, and it settles after a release.
  failed.catch(() => {});
  return failed;
}

export async function start(
  sdk: Sdk,
  remove: Remove,
  spec: MicrosandboxWorkspace,
  signal: AbortSignal,
): Promise<WorkspaceInstance> {
  signal.throwIfAborted();
  const name = `${namePrefix}${randomUUID()}`;
  try {
    const hostPort = await freeLoopbackPort();
    const sandbox = await create(builderFor(sdk, name, spec, hostPort), signal);
    signal.throwIfAborted();
    const service = await sandbox.execDefaultStream();
    return {
      failed: watch(name, Promise.race([sandbox.waitUntilStopped(), service.wait()])),
      ready: async () => ({ url: `http://127.0.0.1:${hostPort}` }),
      release: () => remove(name),
    };
  } catch (error) {
    throw await discard(
      error,
      () => remove(name),
      `Failed to start workspace microVM "${name}" and to confirm its removal`,
    );
  }
}
