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
    path: '/users/:id',
    params: z.object({ id: z.string() }),
    response: user,
    responses: { 200: user, 404: failure },
  },
});

const t = tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('../servers/users.ts', import.meta.url))],
    ready: { type: 'http', path: '/health', timeoutMs: 5000 },
  }),
  // With a contract the test receives `api.client`, typed: operations, inputs and responses.
  { contract },
);

export default t;
