import { expect } from 'vitest';
import { grpc } from 'tinfra/protocols';
import { vitest } from 'tinfra/vitest';
// The generated view of `tinfra.config.ts`: the same project, with `api.client` typed.
import { project } from './.tinfra/project.mjs';

// Bind Vitest to the project; the callbacks get the bindings they destructure.
const test = project.test(vitest);

test('greets by name', async ({ api }) => {
  const reply = await api.client.greet.call({ name: 'Ada' }, { timeoutMs: 5000 });
  expect(reply.message).toBe('Hello, Ada!');
});

test('refuses an empty name', async ({ api }) => {
  const result = await api.client.greet.result({ name: '' });
  result.expectCode(grpc.status.INVALID_ARGUMENT);
  expect(result.status.message).toBe('name is required');
});
