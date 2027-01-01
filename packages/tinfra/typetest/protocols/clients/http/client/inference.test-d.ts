import { expectTypeOf } from 'vitest';
import { http } from 'tinfra/protocols';
import type { HttpContract } from 'tinfra/protocols';
import type { StandardSchemaV1 } from '@standard-schema/spec';

declare const params: StandardSchemaV1<{ readonly id: string }, { readonly id: string }>;
declare const response: StandardSchemaV1<unknown, { readonly name: string }>;

// An inline contract keeps its methods, paths and statuses without `as const`.
const client = http.client({
  baseUrl: 'http://localhost:8080',
  contract: http.define({
    getUser: {
      method: 'GET',
      path: '/users/{id}',
      input: { path: params },
      responses: { 200: response, 404: params, 204: undefined },
    },
  }),
});
const input = { path: { id: 'u1' } };
expectTypeOf(client.getUser.call(input)).toEqualTypeOf<
  Promise<{ readonly name: string } | undefined>
>();
// @ts-expect-error -- declared path parameter accepts only a string
void client.getUser.call({ path: { id: 1 } });

const statusResult = await client.getUser.result(input);
if (statusResult.status === 200) {
  expectTypeOf(statusResult.data).toEqualTypeOf<{ readonly name: string }>();
  expectTypeOf(statusResult.ok).toEqualTypeOf<true>();
} else if (statusResult.status === 404) {
  expectTypeOf(statusResult.data).toEqualTypeOf<{ readonly id: string }>();
  expectTypeOf(statusResult.ok).toEqualTypeOf<false>();
} else {
  expectTypeOf(statusResult.data).toEqualTypeOf<undefined>();
}
expectTypeOf((await client.getUser.exchange(input)).response).toEqualTypeOf<Response>();

declare const unknownContract: HttpContract;
const unknownClient = http.client({ baseUrl: 'http://localhost:8080', contract: unknownContract });
// @ts-expect-error -- a fully widened contract no longer identifies its operation inputs
void unknownClient.getUser?.call();
