import { expectTypeOf } from 'vitest';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { http } from 'tinfra/protocols';
import type { HttpInput } from 'tinfra/protocols';

declare const path: StandardSchemaV1<{ id: number }, { id: string }>;
declare const query: StandardSchemaV1<{ tag: string[] } | undefined, { tag: string[] } | undefined>;
declare const body: StandardSchemaV1<boolean, boolean>;
const client = http.client({
  baseUrl: 'https://example.test',
  contract: http.define({
    edit: {
      method: 'PATCH',
      path: '/{id}',
      input: { path, query, body },
      response: undefined,
      responses: { 204: undefined },
    },
    search: { method: 'GET', path: '/', input: { query }, responses: { 204: undefined } },
    legacy: { method: 'GET', path: '/', response: body },
  }),
});
expectTypeOf(client.call('edit', { path: { id: 1 }, body: false })).toEqualTypeOf<
  Promise<undefined>
>();
void client.call('search');
void client.call('search', { query: { tag: ['one'] } });
// @ts-expect-error input type, not transformed output
void client.call('edit', { path: { id: '1' }, body: false });
// @ts-expect-error required body
void client.call('edit', { path: { id: 1 } });
// @ts-expect-error unknown query shape
void client.call('search', { query: { tag: 1 } });
void client.raw('edit', { path: { id: 'invalid' }, body: 'invalid' }, { validateRequest: false });
void client.raw('edit', { path: { id: 1 }, body: false });
// @ts-expect-error invalid input requires explicitly disabling request validation
void client.raw('edit', { path: { id: 'invalid' }, body: 'invalid' });
// @ts-expect-error true does not disable request validation
void client.raw('edit', { path: { id: 'invalid' }, body: 'invalid' }, { validateRequest: true });
// @ts-expect-error request validation bypass is only available to structured operations
void client.raw('legacy', { body: 'invalid' }, { validateRequest: false });

declare const widenedInput: HttpInput;
const widenedClient = http.client({
  baseUrl: 'https://example.test',
  contract: http.define({
    edit: { method: 'PATCH', path: '/', input: widenedInput, responses: { 204: undefined } },
    precise: { method: 'PATCH', path: '/', input: { body }, responses: { 204: undefined } },
  }),
});
// @ts-expect-error widened input does not preserve which locations are required
void widenedClient.call('edit');
// @ts-expect-error widened input cannot safely accept an arbitrary input object
void widenedClient.call('edit', {});
void widenedClient.call('precise', { body: false });
// @ts-expect-error precise input still requires its body
void widenedClient.call('precise');
