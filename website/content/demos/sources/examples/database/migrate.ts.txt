// Stands for your migration tool (Prisma, Drizzle, a SQL runner): it receives the database in DATABASE_URL.
import { Client } from 'pg';

const client = new Client({ connectionString: process.env['DATABASE_URL'] });
await client.connect();
await client.query(`
  CREATE TABLE IF NOT EXISTS users (
    id integer PRIMARY KEY,
    name text NOT NULL,
    bio text,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS memberships (
    user_id integer NOT NULL REFERENCES users (id),
    team text NOT NULL,
    active boolean NOT NULL DEFAULT true,
    PRIMARY KEY (user_id, team)
  );
`);
await client.end();
