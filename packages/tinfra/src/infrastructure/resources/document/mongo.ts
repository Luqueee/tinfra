import { mongoDriver } from '../../drivers/mongodb';
import type { Ready } from '../../../runtime/resources/providers';
import { defineContainerResource } from '../define';

/** Options of the MongoDB resource. */
export interface MongoOptions {
  /** Root user, created on first start; give it together with `password`. */
  readonly username?: string;
  /** Root password; give it together with `username`. */
  readonly password?: string;
}

function build({ username, password }: MongoOptions = {}, serverPort: number) {
  if ((username === undefined) !== (password === undefined))
    throw new TypeError('MongoDB needs username and password together');
  const login =
    username === undefined || password === undefined
      ? ''
      : `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`;
  const auth =
    username === undefined || password === undefined
      ? ''
      : ` -u "$TINFRA_MONGO_USER" -p "$TINFRA_MONGO_PASSWORD" --authenticationDatabase admin`;
  // The temporary server of the first start listens on loopback only, so the probe asks the address
  // the final server binds: it answers only once the user exists and the server is the real one.
  const ready: Ready = {
    type: 'exec',
    command: [
      'sh',
      '-c',
      `mongosh --quiet --host "$(hostname -i | cut -d' ' -f1)" --port ${serverPort}${auth} --eval "db.adminCommand({ping:1}).ok" | grep -qx 1`,
    ],
    timeoutMs: 60_000,
  };
  return {
    ...(username === undefined || password === undefined
      ? {}
      : {
          env: {
            MONGO_INITDB_ROOT_USERNAME: username,
            MONGO_INITDB_ROOT_PASSWORD: password,
            TINFRA_MONGO_USER: username,
            TINFRA_MONGO_PASSWORD: password,
          },
        }),
    ready,
    expose: {
      url: ({ host, port }: { host: string; port: number }) =>
        `mongodb://${login}${host}:${port}/${login === '' ? '' : '?authSource=admin'}`,
    },
  };
}

/**
 * A MongoDB server in a container, ready when the real server answers `ping` (not the temporary
 * one of the first start).
 *
 * Needs the `containers` capability. Nothing is persisted beyond the session.
 *
 * @param options - `username` and `password` for the root user, plus `container` (image, port and the
 * rest of how it runs); all optional.
 * @returns A resource with the outputs `url` (credentials URL-encoded, `authSource=admin`), `host`, `port` and `address`.
 * @remarks With `database`, each test receives a typed `client` of its documents; `collections`
 * validates them. Without `database` there is no client.
 * @example
 * ```ts
 * const t = tinfra
 *   .use(docker())
 *   .bind('mongo', mongo({ username: 'app', password: 's3cret', database: 'app' }));
 * ```
 */
export const mongo = defineContainerResource({
  name: 'mongo',
  defaultImage: 'mongo:7',
  defaultPort: 27017,
  protocol: 'mongodb',
  protectedEnv: [
    'MONGO_INITDB_ROOT_USERNAME',
    'MONGO_INITDB_ROOT_PASSWORD',
    'MONGO_INITDB_ROOT_USERNAME_FILE',
    'MONGO_INITDB_ROOT_PASSWORD_FILE',
    'TINFRA_MONGO_USER',
    'TINFRA_MONGO_PASSWORD',
  ],
  documentDriver: mongoDriver,
  build,
});
