import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';
import { isAbsolute } from 'node:path';
import type * as Protobuf from '@bufbuild/protobuf';
import type * as Grpc from '@grpc/grpc-js';
import type { ClientSecurity, GrpcClientOptions, Metadata } from './model';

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

export function toGrpcMetadata(values: Metadata | undefined): Grpc.Metadata {
  const { Metadata } = transport();
  const metadata = new Metadata();
  for (const [key, entries] of Object.entries(values ?? {})) {
    for (const entry of entries)
      metadata.add(key, typeof entry === 'string' ? entry : Buffer.from(entry));
  }
  return metadata;
}

export function fromGrpcMetadata(metadata: Grpc.Metadata): Metadata {
  return Object.fromEntries(Object.keys(metadata.getMap()).map((key) => [key, metadata.get(key)]));
}

function buffer(value: string | Uint8Array | undefined): Buffer | undefined {
  return value === undefined ? undefined : Buffer.from(value);
}

function channelSecurity(security: ClientSecurity, hostname: string) {
  const { credentials } = transport();
  if (security.kind === 'insecure') return credentials.createInsecure();
  if ((security.cert === undefined) !== (security.key === undefined))
    throw new TypeError('TLS client certificate and key must be supplied together');
  const host = hostname.startsWith('[') ? hostname.slice(1, -1) : hostname;
  return credentials.createSsl(
    buffer(security.ca),
    buffer(security.key),
    buffer(security.cert),
    isIP(host)
      ? {
          checkServerIdentity: (_, cert) =>
            new X509Certificate(cert.raw).checkIP(host)
              ? undefined
              : new Error(`Certificate does not match IP address ${host}`),
        }
      : undefined,
  );
}

const channelOptions = {
  'grpc.enable_retries': 0,
  'grpc.max_receive_message_length': 4 * 1024 * 1024,
  'grpc.max_send_message_length': 4 * 1024 * 1024,
};

function openTcpChannel(baseUrl: string, security: ClientSecurity): Grpc.Client {
  const url = new URL(baseUrl);
  const secure = security.kind === 'tls';
  if (
    url.protocol !== (secure ? 'https:' : 'http:') ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new TypeError('Client URL must be an origin matching its explicit security mode');
  const { Client } = transport();
  return new Client(
    `${url.hostname}:${url.port || (secure ? '443' : '80')}`,
    channelSecurity(security, url.hostname),
    channelOptions,
  );
}

export function openChannel(options: GrpcClientOptions): Grpc.Client {
  if (options.socketPath === undefined) return openTcpChannel(options.baseUrl, options.security);
  if (options.baseUrl !== undefined || options.security.kind !== 'insecure')
    throw new TypeError('Unix socket transport cannot be combined with a TCP origin or TLS');
  if (process.platform === 'win32')
    throw new TypeError('Unix socket transport is not supported on Windows');
  if (!isAbsolute(options.socketPath) || options.socketPath.includes('\0'))
    throw new TypeError('Client socketPath must be an absolute Unix socket path');
  const { Client, credentials } = transport();
  return new Client(`unix:${options.socketPath}`, credentials.createInsecure(), channelOptions);
}
