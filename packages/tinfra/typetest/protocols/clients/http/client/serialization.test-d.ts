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
      responses: { 204: undefined },
    },
    search: { method: 'GET', path: '/', input: { query }, responses: { 204: undefined } },
  }),
});
expectTypeOf(client.edit.call({ path: { id: 1 }, body: false })).toEqualTypeOf<
  Promise<undefined>
>();
void client.search.call();
void client.search.call({ query: { tag: ['one'] } });
// @ts-expect-error input type, not transformed output
void client.edit.call({ path: { id: '1' }, body: false });
// @ts-expect-error required body
void client.edit.call({ path: { id: 1 } });
// @ts-expect-error unknown query shape
void client.search.call({ query: { tag: 1 } });

declare const widenedInput: HttpInput;
declare const unsureInput: { readonly body?: StandardSchemaV1<boolean> };
const widenedClient = http.client({
  baseUrl: 'https://example.test',
  contract: http.define({
    edit: { method: 'PATCH', path: '/', input: widenedInput, responses: { 204: undefined } },
    unsure: { method: 'PATCH', path: '/', input: unsureInput, responses: { 204: undefined } },
    empty: { method: 'PATCH', path: '/', input: {}, responses: { 204: undefined } },
    precise: { method: 'PATCH', path: '/', input: { body }, responses: { 204: undefined } },
  }),
});
// @ts-expect-error widened input does not preserve which locations are required
void widenedClient.edit.call();
// @ts-expect-error a location that may be missing does not say whether the call needs it
void widenedClient.unsure.call();
void widenedClient.empty.call();
// @ts-expect-error widened input cannot safely accept an arbitrary input object
void widenedClient.edit.call({});
void widenedClient.precise.call({ body: false });
// @ts-expect-error precise input still requires its body
void widenedClient.precise.call();
