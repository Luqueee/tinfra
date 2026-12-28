import { fileURLToPath } from 'node:url';
import { tinfra, service } from 'tinfra';

export default tinfra.bind('service', service({
  command: ['node', 'server.js'],
  cwd: fileURLToPath(new URL('./service', import.meta.url)),
  env: { PORT: '{port}' },
  ready: { type: 'tcp' },
}));
