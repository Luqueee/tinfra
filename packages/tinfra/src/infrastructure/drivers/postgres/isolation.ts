import { TinfraError } from '../../../runtime/errors';
import type { IsolationSpec } from '../../../runtime/databases';
import type { Client } from 'pg';
import { postgresDialect } from './dialect';

const minimumVersion = 130000;
const busy = '55006';
const quote = (name: string) => postgresDialect.quote(name);

const unsupported = (message: string, options?: ErrorOptions) =>
  new TinfraError('isolation_unsupported', message, options);

const databaseUrl = (url: string, name: string) => {
  const next = new URL(url);
  next.pathname = `/${encodeURIComponent(name)}`;
  return next.toString();
};

/** The four operations PostgreSQL needs to isolate databases with `CREATE DATABASE ... TEMPLATE`. */
export const postgresIsolationSpec: IsolationSpec<Client> = {
  adminUrl: (url) => databaseUrl(url, 'postgres'),
  databaseUrl,
  async check(admin) {
    const version = await admin.query<{ n: number }>(
      `SELECT current_setting('server_version_num')::int AS n`,
    );
    if ((version.rows[0]?.n ?? 0) < minimumVersion)
      throw unsupported('Isolating a database needs PostgreSQL 13 or later');
    const role = await admin.query<{ ok: boolean }>(
      `SELECT rolcreatedb OR rolsuper AS ok FROM pg_roles WHERE rolname = current_user`,
    );
    if (role.rows[0]?.ok !== true)
      throw unsupported('The database role needs the CREATEDB privilege to isolate tests');
  },
  async createTemplate(admin, name) {
    await admin.query(`CREATE DATABASE ${quote(name)}`);
  },
  async copy(admin, from, to) {
    try {
      await admin.query(`CREATE DATABASE ${quote(to)} TEMPLATE ${quote(from)}`);
    } catch (cause) {
      if (typeof cause === 'object' && cause !== null && Reflect.get(cause, 'code') === busy)
        throw unsupported(
          'The template database must have no other connections while it is copied',
          {
            cause,
          },
        );
      throw cause;
    }
  },
  async drop(admin, name) {
    await admin.query(`DROP DATABASE IF EXISTS ${quote(name)} WITH (FORCE)`);
  },
  async list(admin, prefix) {
    const { rows } = await admin.query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE starts_with(datname, $1) ORDER BY datname',
      [prefix],
    );
    return rows.map(({ datname }) => datname);
  },
};
