import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { http } from 'tinfra/protocols';
import { nestlet, workspaces } from '@tinfra/workspaces';
import { z } from 'zod';

const env = { EXTRA: JSON.stringify('hello from Tinfra') };
const port = 8080;
const input = process.env.TINFRA_NESTLET_INPUT;
const command = process.env.TINFRA_OCI_HTTP_WORKLOAD;

function application() {
  if (input !== undefined) {
    return workspaces(nestlet(input))(
      { imageId: 'http', argv: ['/workload', 'serve-http'], guestTcpPort: port, env },
      { readyPath: '/health' },
    );
  }
  if (!command) {
    throw new Error(
      'Set TINFRA_NESTLET_INPUT for KVM or TINFRA_OCI_HTTP_WORKLOAD for a local process.',
    );
  }
  return service({
    command: [command, 'serve-http'],
    env,
    listen: { port },
    ready: { type: 'http', path: '/health' },
    endpoints: { url: { protocol: 'http' } },
  });
}

const contract = http.define({
  health: { method: 'GET', path: '/health', responses: { 200: z.string() } },
});

export default tinfra.bind('api', application(), { client: http.bind(contract) });
