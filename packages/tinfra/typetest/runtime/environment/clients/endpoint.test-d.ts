import { expectTypeOf } from 'vitest';
import type {
  ClientFactory,
  ClientOptions,
  EndpointClientFactory,
} from '../../../../src/runtime/environment/clients';

interface HttpClient {
  get(): string;
}
interface GrpcClient {
  unary(): number;
}

// An HTTP factory and a gRPC factory: each names what it needs and reads its own address.
const http: EndpointClientFactory<HttpClient, 'http'> = Object.assign(
  (outputs: Readonly<Record<string, string>>) =>
    Promise.resolve({ get: () => outputs['url'] ?? '' }),
  { endpoint: { protocol: 'http' as const } },
);
const grpc: EndpointClientFactory<GrpcClient, 'grpc', 'inventory'> = Object.assign(
  (outputs: Readonly<Record<string, string>>, { signal }: { readonly signal: AbortSignal }) => {
    signal.throwIfAborted();
    return Promise.resolve({ unary: () => Number(outputs['inventory']) });
  },
  { endpoint: { protocol: 'grpc' as const, name: 'inventory' as const } },
);

// Planning reads the requirement, with its literals, before anything is acquired.
expectTypeOf(grpc.endpoint.protocol).toEqualTypeOf<'grpc'>();
expectTypeOf(grpc.endpoint.name).toEqualTypeOf<'inventory' | undefined>();

// It stays a client factory, so binding takes it as it is today.
expectTypeOf(http).toExtend<ClientFactory<HttpClient>>();
export const options: readonly ClientOptions[] = [{ client: http }, { client: grpc }];

declare const plain: ClientFactory<HttpClient>;
// @ts-expect-error -- a factory that states no endpoint is not one of these
export const unstated: EndpointClientFactory<HttpClient> = plain;
// @ts-expect-error -- the protocol is the declared one
export const mistaken: EndpointClientFactory<GrpcClient, 'http'> = grpc;
