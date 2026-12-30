import { expectTypeOf } from 'vitest';
import type { GetOperation } from '../../../../../src/protocols/contracts/http/define';
import { http } from 'tinfra/protocols';
import type { HttpContract } from 'tinfra/protocols';
import type { StandardSchemaV1 } from '@standard-schema/spec';

const params: StandardSchemaV1<{ readonly id: string }, { readonly id: string }> = {
  '~standard': {
    version: 1,
    vendor: 'type-test',
    validate(value) {
      if (
        typeof value === 'object' &&
        value !== null &&
        'id' in value &&
        typeof value.id === 'string'
      ) {
        return { value: { id: value.id } };
      }
      return { issues: [{ message: 'Expected id' }] };
    },
  },
};
const response: StandardSchemaV1<unknown, { readonly name: string }> = {
  '~standard': {
    version: 1,
    vendor: 'type-test',
    validate(value) {
      return typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        typeof value.name === 'string'
        ? { value: { name: value.name } }
        : { issues: [{ message: 'Expected name' }] };
    },
  },
};
const client = http.client({
  baseUrl: 'http://localhost:8080',
  contract: http.define({ getUser: { method: 'GET', path: '/users/:id', params, response } }),
});
const user = client.call('getUser', { id: 'u1' });
expectTypeOf(user).toEqualTypeOf<Promise<{ readonly name: string }>>();
// @ts-expect-error -- declared path parameter accepts only a string
void client.call('getUser', { id: 1 });

const declaredOperation: GetOperation<typeof params, typeof response> = {
  method: 'GET',
  path: '/users/:id',
  params,
  response,
};
const declaredHealth: GetOperation<undefined, typeof response> = {
  method: 'GET',
  path: '/health',
  response,
};
const declaredClient = http.client({
  baseUrl: 'http://localhost:8080',
  contract: { getUser: declaredOperation, health: declaredHealth },
});
expectTypeOf(declaredClient.call('getUser', { id: 'u1' })).toEqualTypeOf<
  Promise<{ readonly name: string }>
>();
void declaredClient.call('health');
// @ts-expect-error -- explicitly declared operation still requires input
void declaredClient.call('getUser');
// @ts-expect-error -- explicitly declared operation rejects invalid input
void declaredClient.call('getUser', { id: 1 });
// @ts-expect-error -- parameterless operations do not accept parameter objects
void declaredClient.call('health', { id: 'u1' });

declare const unknownContract: HttpContract;
const unknownClient = http.client({ baseUrl: 'http://localhost:8080', contract: unknownContract });
// @ts-expect-error -- a fully widened contract no longer identifies its operation inputs
void unknownClient.call('getUser');

const declaredResponses = http.client({
  baseUrl: 'http://localhost:8080',
  contract: http.define({
    getUser: {
      method: 'GET',
      path: '/users/:id',
      params,
      response,
      responses: { 200: response, 404: params, 204: undefined },
    },
  }),
});
const statusResult = await declaredResponses.result('getUser', { id: 'u1' });
if (statusResult.status === 200) {
  expectTypeOf(statusResult.data).toEqualTypeOf<{ readonly name: string }>();
  expectTypeOf(statusResult.ok).toEqualTypeOf<true>();
  // @ts-expect-error -- successful body is not the declared failure body
  const failureData: { readonly id: string } = statusResult.data;
  expectTypeOf(failureData).toEqualTypeOf<{ readonly id: string }>();
} else if (statusResult.status === 404) {
  expectTypeOf(statusResult.data).toEqualTypeOf<{ readonly id: string }>();
  expectTypeOf(statusResult.ok).toEqualTypeOf<false>();
  // @ts-expect-error -- failure body is not the declared success body
  const successData: { readonly name: string } = statusResult.data;
  expectTypeOf(successData).toEqualTypeOf<{ readonly name: string }>();
} else {
  expectTypeOf(statusResult.data).toEqualTypeOf<undefined>();
}
expectTypeOf(declaredResponses.call('getUser', { id: 'u1' })).toEqualTypeOf<
  Promise<{ readonly name: string } | undefined>
>();
const rawResult = await declaredResponses.raw('getUser', { id: 'u1' });
expectTypeOf(rawResult.response).toEqualTypeOf<Response>();
