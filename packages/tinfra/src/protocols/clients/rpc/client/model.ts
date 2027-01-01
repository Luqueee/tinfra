import type {
  DescMethodBiDiStreaming,
  DescMethodClientStreaming,
  DescMethodServerStreaming,
  DescMethodUnary,
  DescMessage,
  DescService,
  MessageInitShape,
  MessageShape,
} from '@bufbuild/protobuf';

export type Metadata = Readonly<Record<string, readonly (string | Uint8Array)[]>>;
export interface UnaryOptions {
  readonly metadata?: Metadata;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}
export interface UnaryStatus {
  readonly code: number;
  readonly message: string;
}
/** Who ended a call on this side. Absent: its status says the rest. */
export type EndedBy = 'caller' | 'deadline';
/** What a unary call ended with. `expectCode` asserts the status and narrows. */
export type UnaryResult<T> = {
  readonly status: UnaryStatus;
  readonly headers: Metadata;
  readonly trailers: Metadata;
  /** The caller's signal cancelled the call, or its own deadline ran out. */
  readonly endedBy?: EndedBy;
  /** Throws `UnaryCallError` on another code; `OK` also needs a decoded message. */
  expectCode<C extends number>(
    code: C,
  ): [C] extends [0]
    ? Exclude<UnaryResult<T>, { readonly error: Error }>
    : 0 extends C
      ? UnaryResult<T>
      : Extract<UnaryResult<T>, { readonly error: Error }> & {
          readonly status: { readonly code: C };
        };
} & (
  | { readonly data: T }
  | { readonly error: Error; readonly data?: T; readonly decodeError?: Error }
);
export interface UnaryMethod<I, O> {
  call(input: I, options?: UnaryOptions): Promise<O>;
  result(input: I, options?: UnaryOptions): Promise<UnaryResult<O>>;
}
export type ClientSecurity =
  | { readonly kind: 'insecure' }
  | {
      readonly kind: 'tls';
      readonly ca?: string | Uint8Array;
      readonly cert?: string | Uint8Array;
      readonly key?: string | Uint8Array;
    };
export type GrpcClientOptions =
  | {
      readonly baseUrl: string;
      readonly socketPath?: never;
      readonly security: ClientSecurity;
    }
  | {
      readonly socketPath: string;
      readonly baseUrl?: never;
      readonly security: { readonly kind: 'insecure' };
    };
/** What a stream call accepts: call metadata, a signal that cancels it, and a deadline for the whole stream. */
export type StreamOptions = UnaryOptions;
/** How a stream ended; it carries what unary results carry. */
export interface StreamStatus {
  readonly status: UnaryStatus;
  readonly headers: Metadata;
  readonly trailers: Metadata;
  /** The caller cancelled the stream, or its own deadline ran out. */
  readonly endedBy?: EndedBy;
  /** Throws `StreamCallError` on another code. */
  expectCode<C extends number>(code: C): StreamStatus & { readonly status: { readonly code: C } };
}
interface StreamCall extends AsyncDisposable {
  /** Ends the call now. Whatever the transport reports afterwards for it is absorbed, never thrown. */
  cancel(): void;
  /** Settles, never rejects, when the call has ended, however it ended. */
  readonly done: Promise<StreamStatus>;
}
/** The messages of a server-streaming call; iterate once. A status other than OK throws `StreamCallError`. */
export interface ServerStream<O> extends StreamCall, AsyncIterable<O> {}
/** A client-streaming call: send messages, then `finish()` for the single response. */
export interface ClientStream<I, O> extends StreamCall {
  /** Resolves when the transport has accepted the message. */
  send(message: I): Promise<void>;
  /** Half-closes the call and resolves with the response, or throws `StreamCallError`. */
  finish(): Promise<O>;
}
/** A bidirectional call: `send`, iterate the replies once, and `end()` to half-close. */
export interface BidiStream<I, O> extends StreamCall, AsyncIterable<O> {
  send(message: I): Promise<void>;
  /** Half-closes the sending side and resolves when it has been flushed. */
  end(): Promise<void>;
}
export interface ServerStreamMethod<I, O> {
  open(input: I, options?: StreamOptions): ServerStream<O>;
}
export interface ClientStreamMethod<I, O> {
  open(options?: StreamOptions): ClientStream<I, O>;
}
export interface BidiStreamMethod<I, O> {
  open(options?: StreamOptions): BidiStream<I, O>;
}
export interface GrpcClient extends AsyncDisposable {
  bind<M extends DescMethodUnary>(
    method: M,
  ): UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
  bind<M extends DescMethodServerStreaming>(
    method: M,
  ): ServerStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
  bind<M extends DescMethodClientStreaming>(
    method: M,
  ): ClientStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
  bind<M extends DescMethodBiDiStreaming>(
    method: M,
  ): BidiStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>;
}
/** Services to call over one channel, by the alias the client gives each one. */
export type DescServices = Readonly<Record<string, DescService>>;

type Operation<M> = M extends DescMethodUnary
  ? UnaryMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>
  : M extends DescMethodServerStreaming<DescMessage, infer O>
    ? ServerStreamMethod<MessageInitShape<M['input']>, MessageShape<O>>
    : M extends DescMethodClientStreaming
      ? ClientStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>
      : M extends DescMethodBiDiStreaming
        ? BidiStreamMethod<MessageInitShape<M['input']>, MessageShape<M['output']>>
        : never;

type Operations<S extends DescService> = {
  readonly [K in keyof S['method']]: Operation<S['method'][K]>;
};

/** The operations of one service by local name, or of several under their aliases. */
export type GrpcServiceClient<S extends DescService | DescServices> = (S extends DescService
  ? Operations<S>
  : { readonly [K in keyof S]: S[K] extends DescService ? Operations<S[K]> : never }) &
  AsyncDisposable;
