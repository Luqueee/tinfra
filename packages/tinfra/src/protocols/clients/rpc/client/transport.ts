import type * as Protobuf from '@bufbuild/protobuf';
import type * as Grpc from '@grpc/grpc-js';

type Transport = Pick<
  typeof Grpc,
  'Client' | 'credentials' | 'Metadata' | 'InterceptingCall' | 'status'
>;

function isTransport(value: unknown): value is Transport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'Client' in value &&
    'credentials' in value &&
    'Metadata' in value &&
    'InterceptingCall' in value &&
    'status' in value
  );
}

let loaded: Transport | undefined;

export function transport(): Transport {
  if (!loaded) {
    // A literal require keeps the patched transport in the bundle but defers its initialization.
    const sdk: unknown = require('@grpc/grpc-js');
    if (!isTransport(sdk)) throw new TypeError('Unsupported @grpc/grpc-js module');
    loaded = sdk;
  }
  return loaded;
}

type ServerTransport = Pick<typeof Grpc, 'Server' | 'ServerCredentials'>;

function isServerTransport(value: unknown): value is ServerTransport {
  return (
    typeof value === 'object' && value !== null && 'Server' in value && 'ServerCredentials' in value
  );
}

/** The server half of the transport, only needed by `grpc.serve`. */
export function serverTransport(): ServerTransport {
  const sdk: unknown = transport();
  if (!isServerTransport(sdk)) throw new TypeError('Unsupported @grpc/grpc-js module');
  return sdk;
}

declare function require(id: '@bufbuild/protobuf'): typeof Protobuf;
declare function require(id: string): unknown;

/** The message runtime, deferred like the transport: importing `grpc` must not evaluate it. */
export function codec(): Pick<typeof Protobuf, 'create' | 'fromBinary' | 'toBinary'> {
  return require('@bufbuild/protobuf');
}
