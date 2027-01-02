import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { postgres } from 'tinfra/resources';
import { docker } from 'tinfra/engines';
import { schema } from './schema';

const t = tinfra
  .use(docker())
  // `migrate` is your migration command: `tinfra introspect db` runs it on the fresh database
  // (with DATABASE_URL) before it reads the catalog.
  .bind(
    'db',
    postgres({
      migrate: [process.execPath, fileURLToPath(new URL('./migrate.ts', import.meta.url))],
      schema,
    }),
    // Every test gets its own copy of the migrated database, removed when the test ends; the copy of a failed test is kept.
    { isolate: 'test', keep: 'on-failure' },
  );

export default t;
