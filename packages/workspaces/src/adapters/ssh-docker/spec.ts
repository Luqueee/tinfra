/** What a Docker host needs to start one workspace: an image, its command, and its port. */
export interface SshDockerWorkspace {
  /** Image reference the host's Docker pulls and runs. */
  readonly image: string;
  /** Command and arguments that replace the image's default. */
  readonly command?: readonly string[];
  /** Port the service listens on inside the container. */
  readonly port: number;
  /** Environment variables of the container; they travel as arguments, so they are not secret. */
  readonly env?: Readonly<Record<string, string>>;
}

export interface SshDockerOptions {
  /** The ssh executable. Defaults to `ssh`. */
  readonly ssh?: string;
}

/** Marks the containers this runtime starts, to find any a crash left behind. */
export const label = 'tinfra.workspace=ssh-docker';
export const removalMs = 30_000;
