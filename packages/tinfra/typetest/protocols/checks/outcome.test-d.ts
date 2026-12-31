import { expectTypeOf } from 'vitest';
import type {
  Classified,
  Outcome,
  TransportCode,
  TransportError,
} from '../../../src/protocols/checks';

// An HTTP adapter and a gRPC adapter give the same outcome type; neither is imported here.
function ofHttp(status: number): Outcome {
  const label = `HTTP ${status}`;
  if (status >= 500)
    return { kind: 'crashed', label, failedDependency: status >= 502 && status <= 504 };
  return { kind: status >= 200 && status < 300 ? 'accepted' : 'refused', label };
}

declare const trailers: Readonly<Record<string, readonly string[]>>;
function ofGrpc(status: 'RESOURCE_EXHAUSTED' | 'UNAVAILABLE', endedBy?: 'caller'): Outcome {
  const label = `gRPC ${status}`;
  if (endedBy) return { kind: 'cancelled', label };
  if (status === 'UNAVAILABLE') return { kind: 'crashed', label, failedDependency: true };
  // The adapter applies the trailer rule: nothing received travels on.
  return { kind: Object.keys(trailers).length > 0 ? 'refused' : 'unclassified', label };
}

// Both put it on what they create, and the checks read only that.
declare const httpError: TransportError;
declare const grpcResult: Classified & { readonly status: { readonly code: number } };
function read(value: Classified): Outcome {
  return value['~outcome'];
}
read(httpError);
read(grpcResult);
expectTypeOf(httpError.code).toEqualTypeOf<TransportCode>();
expectTypeOf(httpError.phase).toEqualTypeOf<'dns' | 'connect' | 'before_response' | undefined>();

// The union is closed.
function describe(outcome: Outcome): string {
  switch (outcome.kind) {
    case 'accepted':
    case 'refused':
    case 'cancelled':
    case 'unclassified':
      return outcome.label;
    case 'crashed':
      return `${outcome.label} ${outcome.failedDependency}`;
    case 'transport':
      return outcome.code;
    default:
      return outcome satisfies never;
  }
}
describe(ofHttp(200));
describe(ofGrpc('UNAVAILABLE', 'caller'));

export const rejected: readonly Outcome[] = [
  // @ts-expect-error -- an outcome carries no body
  { kind: 'refused', label: 'HTTP 409', body: '{"card":"4111"}' },
  // @ts-expect-error -- a crash says whether a fault may excuse it
  { kind: 'crashed', label: 'HTTP 500' },
  // @ts-expect-error -- a transport failure has a code
  { kind: 'transport', label: 'no response' },
  // @ts-expect-error -- and only a known one
  { kind: 'transport', label: 'tls', code: 'tls' },
  // @ts-expect-error -- every outcome says what it got
  { kind: 'accepted' },
];
