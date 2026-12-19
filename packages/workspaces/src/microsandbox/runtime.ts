import { randomUUID } from 'node:crypto';
import type { WorkspaceInstance, WorkspaceRuntime } from '../runtime';
import { freeLoopbackPort } from './ports';
import { loadSdk, namePrefix, removeSandbox, type Sdk } from './sdk';

/** What a microVM needs to start one workspace: an OCI image, its command and its port. */
export interface MicrosandboxWorkspace {
  /** OCI image reference the microVM boots, such as `docker.io/library/busybox:1.36`. */
  readonly image: string;
  /** Port the service listens on inside the microVM; it is mapped to a free host loopback port. */
  readonly port: number;
  /** Command and arguments that replace the image's default command. */
  readonly command?: readonly string[];
  /** Environment variables of the microVM; they are stored with it, so they are not secret. */
  readonly env?: Readonly<Record<string, string>>;
  /** Virtual CPUs; the Microsandbox default when omitted. */
  readonly cpus?: number;
  /** Memory in MiB; the Microsandbox default when omitted. */
  readonly memoryMiB?: number;
}

export interface MicrosandboxOptions {
  /** Time in milliseconds to stop and remove a microVM; defaults to 30 000. */
  readonly removalTimeoutMs?: number;
}

type Remove = (name: string) => Promise<void>;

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

/** Keeps the primary failure when removing what a failed start created fails too. */
async function discard(error: unknown, remove: Remove, name: string): Promise<unknown> {
  try {
    await remove(name);
    return error;
  } catch (cleanup) {
    return new AggregateError(
      [error, cleanup],
      `Failed to start workspace microVM "${name}" and to confirm its removal`,
    );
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

async function start(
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
    throw await discard(error, remove, name);
  }
}

/**
 * Runs workspaces as Microsandbox microVMs on this machine. The microVM boots an existing OCI
 * image and maps its port to a free host loopback port, so the endpoint is a plain loopback URL
 * and nothing is exposed on the network. There is no fallback to Docker or a local process.
 *
 * Install `microsandbox` 0.8.7 next to Tinfra; it is loaded only when a workspace starts. The
 * host needs hardware virtualization (`/dev/kvm` on Linux). Every microVM is named with the
 * `tinfra-` prefix, so any a crash leaves behind can be found.
 *
 * @param options - Removal timeout.
 * @returns A runtime for {@link workspaces}.
 */
export function microsandbox(
  options: MicrosandboxOptions = {},
): WorkspaceRuntime<MicrosandboxWorkspace> {
  const { removalTimeoutMs = 30_000 } = options;
  return {
    kind: 'microsandbox',
    async connect() {
      const sdk = await loadSdk();
      const remove: Remove = (name) => removeSandbox(sdk, name, removalTimeoutMs);
      return {
        close: async () => {},
        acquire: (spec, { signal }) => start(sdk, remove, spec, signal),
      };
    },
  };
}
