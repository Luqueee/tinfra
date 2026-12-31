import type {
  BuildOptions,
  BuildSpec,
  ContainerSpec,
  RunningContainer,
} from '../../../../runtime/resources/containers';

export interface DockerClient {
  imageExists(image: string): Promise<boolean>;
  pull(image: string, signal: AbortSignal): Promise<void>;
  /** Builds the context (a build that fails rejects with the end of its output) under `tag`. */
  build(spec: BuildSpec, tag: string, options: BuildOptions): Promise<void>;
  create(spec: ContainerSpec, name: string): Promise<string>;
  start(id: string): Promise<void>;
  /** Sends the stop signal and waits out the grace; resolves also when stopped or gone. */
  stop(id: string, seconds: number, signal: AbortSignal): Promise<void>;
  ports(id: string, ports: readonly number[]): Promise<Readonly<Record<number, number>>>;
  exec(
    id: string,
    command: readonly string[],
    signal: AbortSignal,
  ): Promise<{ readonly exitCode: number; readonly stdout: string }>;
  logs(id: string, options?: Parameters<RunningContainer['logs']>[0]): Promise<string>;
  inspect(id: string): ReturnType<NonNullable<RunningContainer['inspect']>>;
  /** Kills and removes the container and its anonymous volumes; resolves once it is gone. */
  remove(id: string): Promise<void>;
  list(key: string): Promise<readonly { readonly id: string; readonly value: string }[]>;
  listByLabel(label: { readonly key: string; readonly value: string }): Promise<readonly string[]>;
}
