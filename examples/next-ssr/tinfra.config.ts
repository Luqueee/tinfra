import { tinfra } from 'tinfra';
import { web } from 'tinfra/protocols';
import { service } from 'tinfra/resources';
import { playwright } from 'tinfra/engines';

const t = tinfra.bind(
  'site',
  service({
    command: ['npm', 'run', 'dev'],
    listen: { port: 3100 },
    endpoints: { url: { protocol: 'http' } },
    ready: { type: 'http', path: '/', timeoutMs: 60_000 },
  }),
  {
    source: { kind: 'web', path: 'web-contract.json' },
    client: web.bind(playwright()),
  },
);

export default t;
