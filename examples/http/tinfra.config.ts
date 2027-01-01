import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { http } from 'tinfra/protocols';
import { z } from 'zod';

const user = z.object({ id: z.string(), name: z.string() });
const failure = z.object({ message: z.string() });

const contract = http.define({
  getUser: {
    method: 'GET',
    path: '/users/{id}',
    input: { path: z.object({ id: z.string() }) },
    responses: { 200: user, 404: failure },
  },
});

const t = tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('../servers/users.ts', import.meta.url))],
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
    // `url` speaks HTTP, so an HTTP client can be bound to it.
    endpoints: { url: { protocol: 'http' } },
  }),
  // The test receives `api.client`, typed: operations, inputs and responses.
  { client: http.bind(contract) },
);

export default t;
