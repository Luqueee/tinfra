import type { Ready } from '../../runtime/resources/providers';

/** Options of a server that speaks the Redis protocol (Redis, Valkey, Dragonfly). */
export interface RedisOptions {
  /** Requires this password (`--requirepass`); by default the server is open on 127.0.0.1 for one session. */
  readonly password?: string;
  /**
   * Extra server arguments appended after the generated ones (`['--databases', '32']`); use them for
   * server settings the application needs. Unlike `container.command`, which is refused with a
   * password, they keep it.
   */
  readonly args?: readonly string[];
}

/**
 * What the servers of the Redis protocol share: the password, the readiness probe with their own
 * command line client, and the `redis://` URL.
 */
export function respBuild(
  server: string,
  cli: string,
  serverPort: number,
  { password, args = [] }: RedisOptions = {},
) {
  const auth = password === undefined ? [] : ['-a', password, '--no-auth-warning'];
  const login = password === undefined ? '' : `:${encodeURIComponent(password)}@`;
  const ready: Ready = {
    type: 'exec',
    command: [cli, '-h', '127.0.0.1', '-p', String(serverPort), ...auth, 'ping'],
    timeoutMs: 30_000,
  };
  return {
    ...(password === undefined && args.length === 0
      ? {}
      : {
          command: [
            server,
            ...(password === undefined ? [] : ['--requirepass', password]),
            ...args,
          ],
        }),
    ...(password === undefined ? {} : { commandRequired: true as const }),
    ready,
    expose: {
      url: ({ host, port }: { host: string; port: number }) => `redis://${login}${host}:${port}`,
    },
  };
}
