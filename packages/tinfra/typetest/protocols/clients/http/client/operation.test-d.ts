import type { StandardSchemaV1 } from '@standard-schema/spec';
import { expectTypeOf } from 'vitest';
import {
  createOperationClient,
  operationTransport,
  type HttpRequestOptions,
  type SkipValidation,
} from '../../../../../src/protocols/clients/http/client';
import { defineOperations } from '../../../../../src/protocols/contracts/http';

interface User {
  readonly id: string;
}
interface NotFound {
  readonly reason: string;
}
declare const user: StandardSchemaV1<unknown, User>;
declare const notFound: StandardSchemaV1<unknown, NotFound>;
declare const body: StandardSchemaV1<{ cents: number }, { cents: string }>;
declare const query: StandardSchemaV1<{ page: number } | undefined, { page: number }>;

const contract = defineOperations({
  create: { method: 'POST', path: '/orders', input: { body }, responses: { 201: user } },
  list: { method: 'GET', path: '/users', input: { query }, responses: { 200: user } },
  health: { method: 'GET', path: '/health', responses: { 204: undefined } },
  find: { method: 'GET', path: '/users/x', responses: { 200: user, 404: notFound } },
});
expectTypeOf(contract.create.method).toEqualTypeOf<'POST'>();
const api = createOperationClient({ baseUrl: 'http://localhost', contract });

declare const signal: AbortSignal;
declare const flag: boolean;
declare const options: HttpRequestOptions;

// No input: options only.
void api.health.call();
void api.health.call({ signal, timeoutMs: 1 });
void api.health.exchange(options);
// @ts-expect-error -- there is no input
void api.health.call(undefined, options);
// @ts-expect-error -- there is nothing to skip
void api.health.exchange({ validateRequest: false });
expectTypeOf(api.health.call()).resolves.toEqualTypeOf<undefined>();

// Optional input: omitted or undefined.
void api.list.call();
void api.list.call(undefined, { signal });
void api.list.call({ query: { page: 1 } });
void api.list.exchange(undefined, { validateRequest: false });
// @ts-expect-error -- options are not an input
void api.list.call({ signal });
// @ts-expect-error -- wrong value
void api.list.call({ query: { page: 'one' } });

// Required input.
void api.create.call({ body: { cents: 1 } }, { signal });
// @ts-expect-error -- input is required
void api.create.call();
// @ts-expect-error -- input is required
void api.create.result(undefined);
// @ts-expect-error -- the wire form is not the input form
void api.create.call({ body: { cents: '1' } });
expectTypeOf(api.create.call({ body: { cents: 1 } })).resolves.toEqualTypeOf<User>();

// Only `exchange` with a literal `false` accepts invalid values, and only in declared locations.
const skip: SkipValidation = { validateRequest: false };
void api.create.exchange({ body: { cents: 'x' } }, skip);
void api.create.exchange({}, { validateRequest: false, timeoutMs: 1 });
// @ts-expect-error -- invalid input needs the literal bypass
void api.create.exchange({ body: { cents: 'x' } });
// @ts-expect-error -- a widened boolean is not the literal
void api.create.exchange({ body: { cents: 'x' } }, { validateRequest: flag });
const widened = { validateRequest: false };
// @ts-expect-error -- a variable widens to boolean
void api.create.exchange({ body: { cents: 'x' } }, widened);
// @ts-expect-error -- not a declared location
void api.create.exchange({ query: {} }, skip);
// @ts-expect-error -- a required operation still needs an input object
void api.create.exchange(undefined, skip);
// @ts-expect-error -- call always validates
void api.create.call({ body: { cents: 1 } }, skip);
// @ts-expect-error -- result always validates
void api.create.result({ body: { cents: 1 } }, { validateRequest: flag });

async function branches() {
  const result = await api.find.result();
  expectTypeOf(result.status).toEqualTypeOf<200 | 404>();
  if (result.status === 404) expectTypeOf(result.data).toEqualTypeOf<NotFound>();
  else expectTypeOf(result.data).toEqualTypeOf<User>();
  const failed = result.expectStatus(404);
  expectTypeOf(failed.data).toEqualTypeOf<NotFound>();
  expectTypeOf(failed.ok).toEqualTypeOf<false>();
  expectTypeOf(failed.response).toEqualTypeOf<Response>();
  // @ts-expect-error -- undeclared status
  result.expectStatus(403);
}
branches satisfies () => Promise<void>;

// Without a contract there is only the raw interface.
const raw = createOperationClient({ baseUrl: 'http://localhost' });
void raw.get('/health', { timeoutMs: 1 });
void operationTransport(api).request('/orders', { method: 'POST', body: '{', signal });
// @ts-expect-error -- a typed client has no free `get`
api.get satisfies unknown;
// @ts-expect-error -- a raw client has no operations
raw.create satisfies unknown;
