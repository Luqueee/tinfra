/** What Nestlet needs to start one workspace: image, command, guest port and environment. */
export interface NestletWorkspace {
  /** Image of the host's `images` configuration the machine boots. */
  readonly imageId: string;
  /** Command and arguments of the workload; the image's default command runs when omitted. */
  readonly argv?: readonly string[];
  /** Port the service listens on inside the machine; the host forwards it to its loopback. */
  readonly guestTcpPort: number;
  /** Environment variables of the workload; they travel in the request, so they are not secret. */
  readonly env?: Readonly<Record<string, string>>;
}

/** The host cannot start a workspace: it lacks a capability the forwarded port needs. */
export class NestletCapabilityError extends Error {
  readonly capability: 'nat' | 'tcp_forward';

  constructor(capability: 'nat' | 'tcp_forward') {
    super(`The Nestlet host does not support "${capability}", which workspaces need`);
    this.name = 'NestletCapabilityError';
    this.capability = capability;
  }
}
