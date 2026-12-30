import type { DescMessage, MessageInitShape, MessageShape } from '@bufbuild/protobuf';
import type { Client, Metadata as GrpcMetadata, StatusObject } from '@grpc/grpc-js';
import { StreamCallError } from './errors';
import { fromGrpcMetadata, toGrpcMetadata } from './metadata';
import type {
  BidiStream,
  ClientStream,
  Metadata,
  ServerStream,
  StreamOptions,
  StreamStatus,
} from './model';
import { codec, transport } from './transport';

/** The two ends of a call that every kind has: how it was opened and how it ended. */
interface Method<I extends DescMessage, O extends DescMessage> {
  readonly path: string;
  readonly encode: (value: MessageInitShape<I>) => Buffer;
  readonly decode: (bytes: Buffer) => MessageShape<O>;
}

export function describe<I extends DescMessage, O extends DescMessage>(method: {
  readonly name: string;
  readonly parent: { readonly typeName: string };
  readonly input: I;
  readonly output: O;
}): Method<I, O> {
  return {
    path: `/${method.parent.typeName}/${method.name}`,
    encode: (value) =>
      Buffer.from(codec().toBinary(method.input, codec().create(method.input, value))),
    decode: (bytes) => codec().fromBinary(method.output, bytes),
  };
}

/** What the lifecycle needs of any gRPC call; every call kind has it. */
interface Call {
  on(event: 'metadata', listener: (metadata: GrpcMetadata) => void): unknown;
  on(event: 'status', listener: (status: StatusObject) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  cancel(): void;
}

function callOptions(options: StreamOptions) {
  return options.timeoutMs === undefined ? {} : { deadline: Date.now() + options.timeoutMs };
}

function serviceError(cause: unknown): StreamCallError {
  if (cause instanceof StreamCallError) return cause;
  if (typeof cause === 'object' && cause !== null && 'code' in cause && 'details' in cause) {
    const { code, details } = cause;
    if (typeof code === 'number' && typeof details === 'string') {
      const trailers =
        'metadata' in cause && cause.metadata instanceof transport().Metadata
          ? fromGrpcMetadata(cause.metadata)
          : {};
      return new StreamCallError({ code, message: details }, trailers, cause);
    }
  }
  return new StreamCallError(
    { code: transport().status.UNKNOWN, message: String(cause) },
    {},
    cause,
  );
}

/** What every kind shares: lifecycle, cancellation (own or by signal) and the final status. */
function lifecycle(call: Call, options: StreamOptions) {
  let headers: Metadata = {};
  let cancelledHere = false;
  const done = new Promise<StreamStatus>((resolve) => {
    call.on('metadata', (metadata: GrpcMetadata) => {
      headers = fromGrpcMetadata(metadata);
    });
    call.on('status', (status: StatusObject) =>
      resolve({
        status: { code: status.code, message: status.details },
        headers,
        trailers: fromGrpcMetadata(status.metadata),
      }),
    );
  });
  // An error is reported by whoever reads or sends; this sink keeps a late one from being unhandled.
  call.on('error', () => {});
  let over = false;
  const cancel = () => {
    cancelledHere = true;
    over = true;
    call.cancel();
  };
  if (options.signal?.aborted) cancel();
  else options.signal?.addEventListener('abort', cancel, { once: true });
  void done.then(() => {
    over = true;
    options.signal?.removeEventListener('abort', cancel);
  });
  return {
    done,
    cancel,
    isOver: () => over,
    /** The error to surface for a failure of the call: none when we cancelled it ourselves. */
    surface: (cause: unknown) => {
      const error = serviceError(cause);
      const cancelled: number = transport().status.CANCELLED;
      return cancelledHere && error.status.code === cancelled ? undefined : error;
    },
    dispose: async () => {
      cancel();
      await done;
    },
  };
}

async function* messages<O>(
  readable: AsyncIterable<O>,
  surface: (cause: unknown) => StreamCallError | undefined,
): AsyncGenerator<O> {
  try {
    yield* readable;
  } catch (cause) {
    const error = surface(cause);
    if (error) throw error;
  }
}

function sender<I>(
  call: { write(message: I, done: (error?: Error | null) => void): boolean },
  isOver: () => boolean,
) {
  return (message: I) =>
    new Promise<void>((resolve, reject) => {
      if (isOver()) return reject(new Error('Stream has ended'));
      call.write(message, (error) => (error ? reject(error) : resolve()));
    });
}

export function openServerStream<I extends DescMessage, O extends DescMessage>(
  client: Client,
  method: Method<I, O>,
  input: MessageInitShape<I>,
  options: StreamOptions,
): ServerStream<MessageShape<O>> {
  const call = client.makeServerStreamRequest(
    method.path,
    method.encode,
    method.decode,
    input,
    toGrpcMetadata(options.metadata),
    callOptions(options),
  );
  const state = lifecycle(call, options);
  return {
    done: state.done,
    cancel: state.cancel,
    [Symbol.asyncIterator]: () => messages<MessageShape<O>>(call, state.surface),
    [Symbol.asyncDispose]: state.dispose,
  };
}

export function openClientStream<I extends DescMessage, O extends DescMessage>(
  client: Client,
  method: Method<I, O>,
  options: StreamOptions,
): ClientStream<MessageInitShape<I>, MessageShape<O>> {
  let settle: { resolve(value: MessageShape<O>): void; reject(error: unknown): void } | undefined;
  const response = new Promise<MessageShape<O>>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // The response may never be asked for (a cancelled call): its rejection is not unhandled.
  response.catch(() => {});
  const call = client.makeClientStreamRequest(
    method.path,
    method.encode,
    method.decode,
    toGrpcMetadata(options.metadata),
    callOptions(options),
    (failure, value) =>
      failure || value === undefined ? settle?.reject(failure) : settle?.resolve(value),
  );
  const state = lifecycle(call, options);
  const send = sender<MessageInitShape<I>>(call, state.isOver);
  return {
    done: state.done,
    cancel: state.cancel,
    send,
    async finish() {
      call.end();
      return response.catch((cause: unknown) => {
        throw state.surface(cause) ?? serviceError(cause);
      });
    },
    [Symbol.asyncDispose]: state.dispose,
  };
}

export function openBidiStream<I extends DescMessage, O extends DescMessage>(
  client: Client,
  method: Method<I, O>,
  options: StreamOptions,
): BidiStream<MessageInitShape<I>, MessageShape<O>> {
  const call = client.makeBidiStreamRequest(
    method.path,
    method.encode,
    method.decode,
    toGrpcMetadata(options.metadata),
    callOptions(options),
  );
  const state = lifecycle(call, options);
  return {
    done: state.done,
    cancel: state.cancel,
    send: sender<MessageInitShape<I>>(call, state.isOver),
    end: () =>
      new Promise<void>((resolve) => {
        call.once('finish', () => resolve());
        call.end();
      }),
    [Symbol.asyncIterator]: () => messages<MessageShape<O>>(call, state.surface),
    [Symbol.asyncDispose]: state.dispose,
  };
}
