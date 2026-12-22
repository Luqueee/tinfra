import type {
  DescMethod,
  DescMethodBiDiStreaming,
  DescMethodClientStreaming,
  DescMethodServerStreaming,
  DescMethodUnary,
  MessageInitShape,
  MessageShape,
} from '@bufbuild/protobuf';
import type { Metadata, UnaryStatus } from '../client';

/** What a handler knows about the call it answers. */
export interface CallContext {
  /** The request metadata the client sent. */
  readonly metadata: Metadata;
  /** Fecha límite real en milisegundos Unix, o Infinity si no hay plazo. */
  readonly deadline?: number;
  /** Aborts when the client cancels the call or the server closes. */
  readonly signal: AbortSignal;
}

/** Sends messages of a streaming response. */
export interface ServerWriter<TOutput> {
  /** Sends one message; resolves once it is written. */
  send(message: TOutput): Promise<void>;
}

export type UnaryHandler<M extends DescMethodUnary> = (
  request: MessageShape<M['input']>,
  call: CallContext,
) => MessageInitShape<M['output']> | Promise<MessageInitShape<M['output']>>;

export type ServerStreamHandler<M extends DescMethodServerStreaming> = (
  request: MessageShape<M['input']>,
  stream: ServerWriter<MessageInitShape<M['output']>>,
  call: CallContext,
) => void | Promise<void>;

export type ClientStreamHandler<M extends DescMethodClientStreaming> = (
  requests: AsyncIterable<MessageShape<M['input']>>,
  call: CallContext,
) => MessageInitShape<M['output']> | Promise<MessageInitShape<M['output']>>;

export type BidiStreamHandler<M extends DescMethodBiDiStreaming> = (
  requests: AsyncIterable<MessageShape<M['input']>>,
  stream: ServerWriter<MessageInitShape<M['output']>>,
  call: CallContext,
) => void | Promise<void>;

/** A handler of any kind, as the server calls it. */
export type HandlerFunction = (...args: never[]) => unknown;

/** A method with the function that answers it; build one with `grpc.handle`. */
export interface Handler {
  readonly method: DescMethod;
  readonly run: HandlerFunction;
}

/** One call the server received. `status` is set when the call ends. */
export interface RecordedCall {
  /** `package.Service/Method`. */
  readonly method: string;
  readonly metadata: Metadata;
  /** False when no handler was given and the server answered `UNIMPLEMENTED`. */
  readonly handled: boolean;
  status: UnaryStatus | undefined;
}

export interface GrpcServer extends AsyncDisposable {
  /** Origin to pass as `baseUrl` of `grpc.client` with an insecure security mode. */
  readonly address: string;
  /** Every call received so far, in arrival order. */
  readonly calls: readonly RecordedCall[];
  /** Resolves with the first call that satisfies `predicate` and has ended; rejects after `timeoutMs` (default 5000). */
  waitFor(
    predicate: (call: RecordedCall) => boolean,
    options?: { readonly timeoutMs?: number },
  ): Promise<RecordedCall>;
  /** Stops accepting calls, cancels the open ones and releases the port. */
  close(): Promise<void>;
}

export interface GrpcServeOptions {
  /** Port on 127.0.0.1; defaults to a free one. */
  readonly port?: number;
}
