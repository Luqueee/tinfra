import type { Client } from '@grpc/grpc-js';
import type {
  DescMethod,
  DescMethodBiDiStreaming,
  DescMethodClientStreaming,
  DescMethodServerStreaming,
  DescMethodUnary,
  DescService,
  MessageInitShape,
  MessageShape,
} from '@bufbuild/protobuf';
import { unaryError } from './evidence';
import { execute } from './execute';
import { describe, openBidiStream, openClientStream, openServerStream } from './stream';
import type {
  BidiStreamMethod,
  ClientStreamMethod,
  DescServices,
  GrpcClient,
  GrpcClientOptions,
  GrpcServiceClient,
  ServerStreamMethod,
  StreamOptions,
  UnaryMethod,
} from './model';
import { openChannel } from './transport';

const isUnary = (method: DescMethod): method is DescMethodUnary => method.methodKind === 'unary';
const isServerStreaming = (method: DescMethod): method is DescMethodServerStreaming =>
  method.methodKind === 'server_streaming';
const isClientStreaming = (method: DescMethod): method is DescMethodClientStreaming =>
  method.methodKind === 'client_streaming';
const isBidiStreaming = (method: DescMethod): method is DescMethodBiDiStreaming =>
  method.methodKind === 'bidi_streaming';

/** The channel of a client and whether it was disposed; shared by everything bound to it. */
interface Binding {
  readonly channel: Client;
  closed: boolean;
}

function openOrThrow({ channel, closed }: Binding): Client {
  if (closed) throw new Error('Client has been disposed');
  return channel;
}

function bindUnary<M extends DescMethodUnary>(
  binding: Binding,
  method: M,
): UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>> {
  const result: UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>['result'] = (
    input,
    callOptions,
  ) => {
    if (binding.closed) return Promise.reject(new Error('Client has been disposed'));
    return execute<M['input'], M['output']>(binding.channel, method, input, callOptions);
  };
  return {
    result,
    async call(input, callOptions) {
      const response = await result(input, callOptions);
      if ('error' in response) throw unaryError(response);
      return response.data;
    },
  };
}

function bindMethod(binding: Binding, method: DescMethod) {
  if (isUnary(method)) return bindUnary(binding, method);
  if (isServerStreaming(method))
    return {
      open: (input: MessageInitShape<typeof method.input>, call?: StreamOptions) =>
        openServerStream(openOrThrow(binding), describe(method), input, call ?? {}),
    };
  if (isClientStreaming(method))
    return {
      open: (call?: StreamOptions) =>
        openClientStream(openOrThrow(binding), describe(method), call ?? {}),
    };
  if (isBidiStreaming(method))
    return {
      open: (call?: StreamOptions) =>
        openBidiStream(openOrThrow(binding), describe(method), call ?? {}),
    };
  throw new TypeError('Unsupported method kind');
}

/** The operations of a service under their local names. */
function operations(binding: Binding, service: DescService) {
  return Object.fromEntries(
    Object.entries(service.method).map(([name, method]) => [
      name,
      Object.freeze(bindMethod(binding, method)),
    ]),
  );
}

type Described = GrpcClientOptions & {
  readonly service?: DescService;
  readonly services?: DescServices;
};

function surface(binding: Binding, { service, services }: Described): object {
  if (service !== undefined && services !== undefined)
    throw new TypeError('A gRPC client takes `service` or `services`, not both');
  if (service !== undefined) return operations(binding, service);
  if (services === undefined) {
    function bind<M extends DescMethodUnary>(
      method: M,
    ): UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    function bind<M extends DescMethodServerStreaming>(
      method: M,
    ): ServerStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    function bind<M extends DescMethodClientStreaming>(
      method: M,
    ): ClientStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    function bind<M extends DescMethodBiDiStreaming>(
      method: M,
    ): BidiStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
    function bind(method: DescMethod) {
      return bindMethod(binding, method);
    }
    return { bind };
  }
  return Object.fromEntries(
    Object.entries(services).map(([alias, item]) => [
      alias,
      Object.freeze(operations(binding, item)),
    ]),
  );
}

/**
 * A client of the gRPC peer at `baseUrl` or `socketPath`, over one channel that disposing closes.
 * With `service` it has the operations of that service by local name, with `services` those of each
 * one under its alias, and with neither it binds the method descriptors you pass to `bind`.
 */
export function client<const S extends DescService>(
  options: GrpcClientOptions & { readonly service: S; readonly services?: never },
): GrpcServiceClient<S>;
export function client<const S extends DescServices>(
  options: GrpcClientOptions & { readonly services: S; readonly service?: never },
): GrpcServiceClient<S>;
export function client(options: GrpcClientOptions): GrpcClient;
export function client(options: Described): object {
  const binding: Binding = { channel: openChannel(options), closed: false };
  return {
    ...surface(binding, options),
    async [Symbol.asyncDispose]() {
      if (!binding.closed) {
        binding.closed = true;
        binding.channel.close();
      }
    },
  };
}
