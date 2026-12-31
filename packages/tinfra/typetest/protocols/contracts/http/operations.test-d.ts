import type { StandardSchemaV1 } from '@standard-schema/spec';
import { expectTypeOf } from 'vitest';
import {
  defineOperations,
  mergeOperations,
  type ExecutableContract,
} from '../../../../src/protocols/contracts/http';

declare const schema: StandardSchemaV1<unknown, string>;
const orders = defineOperations({
  getOrder: { method: 'GET', path: '/orders/{id}', responses: { 200: schema } },
});
const users = defineOperations({
  getUser: { method: 'GET', path: '/users/{id}', responses: { 204: undefined } },
});

const merged = mergeOperations(orders, users);
expectTypeOf(merged.getOrder.path).toEqualTypeOf<'/orders/{id}'>();
expectTypeOf(merged.getUser.responses).toEqualTypeOf<{ readonly 204: undefined }>();
expectTypeOf<keyof typeof merged>().toEqualTypeOf<'getOrder' | 'getUser'>();

// @ts-expect-error -- the same ID twice, even with an identical operation
mergeOperations(orders, orders);

// Dynamic contracts have no known IDs: the runtime compares them.
declare const dynamic: ExecutableContract;
mergeOperations(dynamic, users);
mergeOperations(users, dynamic);

// @ts-expect-error -- a response is a schema or `undefined`
defineOperations({ broken: { method: 'GET', path: '/', responses: { 200: 'text' } } });
