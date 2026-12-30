import type { DescMethodUnary } from '@bufbuild/protobuf';
import { expectTypeOf } from 'vitest';
import type { UnaryMethod, UnaryOptions } from '../../../../src/protocols/clients/rpc/client';
import type { HttpMethod, HttpOperation } from '../../../../src/protocols/contracts/http';

// There is no operation type common to HTTP and gRPC: the HTTP descriptor is what is shared.
declare const createOrder: HttpOperation & { readonly method: 'POST'; readonly path: '/orders' };

// A fault selector matches a method and a route template.
function selector(operation: Pick<HttpOperation, 'method' | 'path'>) {
  return { method: operation.method, path: operation.path };
}
// A browser observer matches the same, and validates by the status map.
function observer(operation: Pick<HttpOperation, 'method' | 'path' | 'responses'>) {
  return operation.responses?.[201];
}
selector(createOrder);
observer(createOrder);
expectTypeOf(createOrder.method).toExtend<HttpMethod>();

// A gRPC unary call already takes what every call of a check needs.
declare const getStock: UnaryMethod<string, number>;
void getStock.result('sku', { signal: AbortSignal.timeout(1000), timeoutMs: 1000 });
expectTypeOf<UnaryOptions>().toExtend<{
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}>();

declare const descriptor: DescMethodUnary;
// @ts-expect-error -- a gRPC method is not a route an HTTP fault or observer can match
selector(descriptor);
