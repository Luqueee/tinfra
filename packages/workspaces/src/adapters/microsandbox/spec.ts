/** Marks the microVMs this runtime starts, to find any a crash left behind. */
export const namePrefix = 'tinfra-';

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
