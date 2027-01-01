import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { web } from 'tinfra/protocols';
import { service } from 'tinfra/resources';
import { playwright } from 'tinfra/engines';

const t = tinfra.bind(
  'routerSite',
  service({
    command: ['npm', 'run', 'dev'],
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    listen: { port: 3101 },
    endpoints: { url: { protocol: 'http' } },
    ready: { type: 'http', path: '/', timeoutMs: 60_000 },
  }),
  {
    source: { kind: 'web', driver: 'playwright' },
    client: web.bind(playwright()),
  },
);

export default t;
