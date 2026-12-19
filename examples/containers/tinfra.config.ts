import { fileURLToPath } from 'node:url';
import { docker, postgres, tinfra, ref, service } from 'tinfra';

const t = tinfra
  // How containers are run: `via: 'cli'` (default) uses the `docker` command, `'api'` uses dockerode.
  .use(docker())
  // A real Postgres, owned by the session: started before the tests, removed after them.
  .bind('db', postgres({ image: 'postgres:17' }))
  .bind('api', ({ db }) =>
    service({
      command: [process.execPath, fileURLToPath(new URL('../servers/echo.ts', import.meta.url))],
      env: { DATABASE_URL: ref(db, 'url') },
      ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    }),
  );

export default t;
