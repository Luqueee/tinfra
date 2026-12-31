import { postgresDriver, postgresIsolation } from '../../drivers/postgres';
import type { Address } from '../../../runtime/resources/providers';
import { defineContainerResource } from '../define';

/** Options specific to PostgreSQL. */
export interface PostgresOptions {
  /** Defaults to `app`. */
  readonly database?: string;
  /** Defaults to `postgres`. */
  readonly user?: string;
  /** Defaults to `tinfra`: the container only listens on 127.0.0.1 and lives for one session. */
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
 * A PostgreSQL server in a container, ready when it accepts TCP connections.
 *
 * @remarks Needs the `containers` capability. Data lives and dies with the session. Migrations
 * run during explicit introspection and on the template of an isolated binding; with
 * `migrateOn: 'start'` they also run on the server once it is ready.
 *
 * @param options - Database credentials, migration command and `container`, how it runs.
 * @returns A resource with the outputs `url` (credentials are URL-encoded), `host`, `port` and `address`.
 * @throws If `container` is invalid or its `env` contradicts the credentials or the port.
 * @example
 * ```ts
 * const t = tinfra
 *   .use(docker())
 *   .bind('db', postgres({ database: 'shop', container: { image: 'postgres:16' } }));
 * await using lab = await t.start({ needs: ['db'] });
 * lab.values.db.url; // postgres://postgres:tinfra@127.0.0.1:49153/shop
 * ```
 */
export const postgres = defineContainerResource({
  name: 'postgres',
  defaultImage: 'postgres:17',
  defaultPort: 5432,
  protocol: 'postgres',
  protectedEnv: ['PGPORT', 'POSTGRES_USER_FILE', 'POSTGRES_PASSWORD_FILE', 'POSTGRES_DB_FILE'],
  relationalDriver: postgresDriver,
  isolation: postgresIsolation,
  build: (options: PostgresOptions = {}, serverPort: number) => {
    if (options.migrateOn === 'start' && options.migrate === undefined)
      throw new Error("migrateOn: 'start' needs a migrate command");
    const { database = 'app', user = 'postgres', password = 'tinfra' } = options;
    const [u, p, d] = [user, password, database].map(encodeURIComponent);
    return {
      env: { POSTGRES_USER: user, POSTGRES_PASSWORD: password, POSTGRES_DB: database },
      ...(options.migrate === undefined ? {} : { migrate: options.migrate }),
      ...(options.migrateOn === 'start' ? { migrateOnStart: true as const } : {}),
      // -h forces TCP: the temporary server of the image's init phase only listens on a socket.
      ready: {
        type: 'exec',
        command: [
          'pg_isready',
          '-h',
          '127.0.0.1',
          '-p',
          String(serverPort),
          '-U',
          user,
          '-d',
          database,
        ],
        timeoutMs: 60_000,
      },
      expose: { url: ({ host, port }: Address) => `postgres://${u}:${p}@${host}:${port}/${d}` },
    };
  },
});
