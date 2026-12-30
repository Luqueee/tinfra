import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tinfra, ref } from 'tinfra';
import { external, service } from 'tinfra/resources';

const t = tinfra
  // A database that already exists: borrowed, so Tinfra never starts or stops it.
  .bind('db', external({ url: 'postgres://localhost:5432/app' }))
  // A service that receives the database URL through its environment.
  .bind('api', ({ db }) =>
    service({
      command: [process.execPath, fileURLToPath(new URL('../servers/echo.ts', import.meta.url))],
      env: { DATABASE_URL: ref(db, 'url') },
      ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    }),
  )
  // A value is something your tests need that Tinfra creates and cleans up for you; `scope` says how
  // often. `test`: a fresh one for every test, removed when the test ends (a scratch directory).
  .value('scratch', () => mkdtemp(join(tmpdir(), 'tinfra-example-')), {
    scope: 'test',
    dispose: (dir) => rm(dir, { recursive: true, force: true }),
  })
  // `session`: built once per worker and shared by all its tests, for what is costly to create
  // (here a stand-in for a user you log in with).
  .value('admin', () => ({ id: randomUUID(), name: 'admin' }), { scope: 'session' });

// `tinfra test` reads the project from the default export.
export default t;
