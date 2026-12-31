import { expectTypeOf } from 'vitest';
import { ResourceError, TinfraError } from '../../../src';
import { SourceError } from '../../../src/artifacts/codegen';
import { HttpStatusError, HttpValidationError, UnaryCallError } from '../../../src/protocols';

declare const thrown: unknown;

if (TinfraError.is(thrown)) {
  expectTypeOf(thrown).toEqualTypeOf<TinfraError>();
  expectTypeOf(thrown.code).toEqualTypeOf<string>();
  // A code is no proof of a class, so the base gives no payload.
  expectTypeOf(thrown).not.toHaveProperty('response');
  expectTypeOf(thrown).not.toHaveProperty('issues');
}

if (HttpStatusError.is(thrown)) {
  expectTypeOf(thrown.code).toEqualTypeOf<'http_status'>();
  expectTypeOf(thrown.response).toEqualTypeOf<Response>();
  expectTypeOf(thrown).not.toHaveProperty('issues');
}

if (HttpValidationError.is(thrown)) expectTypeOf(thrown).toEqualTypeOf<HttpValidationError>();
if (UnaryCallError.is(thrown)) expectTypeOf(thrown.code).toEqualTypeOf<'grpc_status'>();
if (ResourceError.is(thrown)) expectTypeOf(thrown.id).toEqualTypeOf<string>();

if (SourceError.is(thrown)) expectTypeOf<'rails'>().toExtend<typeof thrown.kind>();
