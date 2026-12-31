import { postgresDriver, postgresIsolation } from '../../drivers/postgres';
import type { Address } from '../../../runtime/resources/providers';
import { defineContainerResource } from '../define';
import { refuseMigrateOn } from '../overrides';
import type { DatabasePreparation } from '../../../runtime/databases';

/** Options specific to PostgreSQL. */
export interface PostgresOptions {
  /** Defaults to `app`. */
  readonly database?: string;
  /** Defaults to `postgres`. */
  readonly user?: string;
  /** Defaults to `tinfra`: the container only listens on 127.0.0.1 and lives for one session. */
  readonly password?: string;
  /**
   * Command applying migrations on the host, with the database in `DATABASE_URL`. It runs once on
   * each new server, before anything depends on it; an isolated binding runs it on the template of
   * the copies instead. With a writable host path mounted, declare `{ command, history: 'migrator' }`.
   */
  readonly migrate?: NonNullable<DatabasePreparation['migrate']>;
}

/**
 * A PostgreSQL server in a container, ready when it accepts TCP connections.
 *
 * @remarks Needs the `containers` capability. Data lives and dies with the session, unless a
 * writable host path is mounted, which leaves its provenance uncertain for `migrate`.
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
    refuseMigrateOn('postgres', options);
    const { database = 'app', user = 'postgres', password = 'tinfra' } = options;
    const [u, p, d] = [user, password, database].map(encodeURIComponent);
    return {
      env: { POSTGRES_USER: user, POSTGRES_PASSWORD: password, POSTGRES_DB: database },
      ...(options.migrate === undefined ? {} : { migrate: options.migrate }),
      data: 'new' as const, // The image keeps its data in a volume that lives with the container.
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
