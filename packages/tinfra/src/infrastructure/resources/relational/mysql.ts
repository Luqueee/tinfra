import { mysqlDriver, mysqlIsolation } from '../../drivers/mysql';
import type { Address } from '../../../runtime/resources/providers';
import { defineContainerResource } from '../define';

/** Options specific to MySQL. */
export interface MysqlOptions {
  /** Defaults to `app`. */
  readonly database?: string;
  /** Password of the `root` account. Defaults to `tinfra`: the container only listens on 127.0.0.1 and lives for one session. */
  readonly password?: string;
  /** Command applying migrations on the host with the connection URL in `DATABASE_URL`. */
  readonly migrate?: readonly string[];
  /**
   * When to run `migrate`: `introspect` (the default) leaves the server empty until introspection or
   * an isolated copy needs it; `start` also migrates the server itself once it is ready, so a
   * service that uses it directly finds the schema.
   */
  readonly migrateOn?: 'introspect' | 'start';
}

/**
 * A MySQL 8 server in a container, ready when it answers over TCP.
 *
 * @remarks Needs the `containers` capability. Data lives and dies with the session. The account
 * is `root`, the only one that may create the databases that `isolate` needs. Migrations run
 * during explicit introspection and on the template of an isolated binding, and with
 * `migrateOn: 'start'` on the server itself once it is ready.
 *
 * @param options - Database, root password, migration command and `container`, how it runs.
 * @returns A resource with the outputs `url` (credentials are URL-encoded), `host`, `port` and `address`.
 * @throws If `container` is invalid or its `env` contradicts the credentials or the port.
 * @example
 * ```ts
 * const t = tinfra.use(docker()).bind('db', mysql({ database: 'shop' }), { isolate: 'test' });
 * ```
 */
export const mysql = defineContainerResource({
  name: 'mysql',
  defaultImage: 'mysql:8.4',
  defaultPort: 3306,
  protocol: 'mysql',
  protectedEnv: [
    'MYSQL_TCP_PORT',
    'MYSQL_ROOT_PASSWORD_FILE',
    'MYSQL_DATABASE_FILE',
    'MYSQL_RANDOM_ROOT_PASSWORD',
    'MYSQL_ONETIME_PASSWORD',
  ],
  relationalDriver: mysqlDriver,
  isolation: mysqlIsolation,
  build: (options: MysqlOptions = {}, serverPort: number) => {
    if (options.migrateOn === 'start' && options.migrate === undefined)
      throw new Error("migrateOn: 'start' needs a migrate command");
    const { database = 'app', password = 'tinfra' } = options;
    const [p, d] = [password, database].map(encodeURIComponent);
    return {
      env: { MYSQL_ROOT_PASSWORD: password, MYSQL_DATABASE: database },
      ...(options.migrate === undefined ? {} : { migrate: options.migrate }),
      ...(options.migrateOn === 'start' ? { migrateOnStart: true as const } : {}),
      // -h forces TCP: the temporary server of the image's init phase only listens on a socket.
      ready: {
        type: 'exec',
        command: [
          'mysqladmin',
          'ping',
          '-h',
          '127.0.0.1',
          '-P',
          String(serverPort),
          '-u',
          'root',
          `-p${password}`,
          '--silent',
        ],
        timeoutMs: 120_000,
      },
      expose: { url: ({ host, port }: Address) => `mysql://root:${p}@${host}:${port}/${d}` },
    };
  },
});
