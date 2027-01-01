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

/** One view of a binding: its calls also end when `lifetime` aborts. */
interface View {
  readonly binding: Binding;
  readonly lifetime: AbortSignal | undefined;
}

function within<T extends { readonly signal?: AbortSignal }>({ lifetime }: View, options: T): T {
  if (!lifetime) return options;
  const own = options.signal;
  return { ...options, signal: own ? AbortSignal.any([own, lifetime]) : lifetime };
}

function openOrThrow({ binding: { channel, closed } }: View): Client {
  if (closed) throw new Error('Client has been disposed');
  return channel;
}

function bindUnary<M extends DescMethodUnary>(
  view: View,
  method: M,
): UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>> {
  const result: UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>['result'] = (
    input,
    callOptions,
  ) => {
    const { channel, closed } = view.binding;
    if (closed) return Promise.reject(new Error('Client has been disposed'));
    return execute<M['input'], M['output']>(
      channel,
      method,
      input,
      within(view, callOptions ?? {}),
    );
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

function bindMethod(view: View, method: DescMethod) {
  if (isUnary(method)) return bindUnary(view, method);
  if (isServerStreaming(method))
    return {
      open: (input: MessageInitShape<typeof method.input>, call?: StreamOptions) =>
        openServerStream(openOrThrow(view), describe(method), input, within(view, call ?? {})),
    };
  if (isClientStreaming(method))
    return {
      open: (call?: StreamOptions) =>
        openClientStream(openOrThrow(view), describe(method), within(view, call ?? {})),
    };
  if (isBidiStreaming(method))
    return {
      open: (call?: StreamOptions) =>
        openBidiStream(openOrThrow(view), describe(method), within(view, call ?? {})),
    };
  throw new TypeError('Unsupported method kind');
}

/** The operations of a service under their local names. */
function operations(view: View, service: DescService) {
  return Object.fromEntries(
    Object.entries(service.method).map(([name, method]) => [
      name,
      Object.freeze(bindMethod(view, method)),
    ]),
  );
}

type Described = GrpcClientOptions & {
  readonly service?: DescService;
  readonly services?: DescServices;
};

function surface(view: View, { service, services }: Described): object {
  if (service !== undefined && services !== undefined)
    throw new TypeError('A gRPC client takes `service` or `services`, not both');
  if (service !== undefined) return operations(view, service);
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
      return bindMethod(view, method);
    }
    return { bind };
  }
  return Object.fromEntries(
    Object.entries(services).map(([alias, item]) => [alias, Object.freeze(operations(view, item))]),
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
  return viewable({ binding, lifetime: undefined }, options, async () => {
    if (!binding.closed) {
      binding.closed = true;
      binding.channel.close();
    }
  });
}

const views = new WeakMap<object, { readonly view: View; readonly options: Described }>();

function viewable(view: View, options: Described, dispose: () => Promise<void>): object {
  const made = { ...surface(view, options), [Symbol.asyncDispose]: dispose };
  views.set(made, { view, options });
  return made;
}

/**
 * A view of `client` on the same channel whose calls and streams also end, as cancelled by the
 * caller, when `signal` aborts. Disposing the view closes nothing.
 */
export function scopeGrpcClient<TClient extends object>(
  shared: TClient,
  { signal }: { readonly signal: AbortSignal },
): TClient;
export function scopeGrpcClient(shared: object, { signal }: { readonly signal: AbortSignal }) {
  const source = views.get(shared);
  if (!source) throw new TypeError('Not a gRPC client');
  const { binding, lifetime } = source.view;
  const scoped = lifetime ? AbortSignal.any([lifetime, signal]) : signal;
  return viewable({ binding, lifetime: scoped }, source.options, async () => {});
}
