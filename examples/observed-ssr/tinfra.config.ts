import { fileURLToPath } from 'node:url';
import { tinfra, webClient } from 'tinfra';
import { service } from 'tinfra/resources';
import { playwright } from 'tinfra/engines';

const t = tinfra.bind(
  'site',
  service({
    command: ['npm', 'run', 'dev'],
    cwd: fileURLToPath(new URL('.', import.meta.url)),
    listen: { port: 3198 },
    ready: { type: 'http', path: '/', timeoutMs: 60_000 },
  }),
  {
    source: { kind: 'web', driver: 'playwright' },
    clientScope: 'test',
    client: webClient({ driver: playwright(), model: 'site', root: new URL('.', import.meta.url) }),
  },
);

export default t;
