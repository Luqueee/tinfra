import type { DescMessage, MessageInitShape, MessageShape } from '@bufbuild/protobuf';
import type { Client, Metadata as GrpcMetadata, StatusObject } from '@grpc/grpc-js';
import { endedBy, status, streamError, streamStatus } from './evidence';
import type {
  BidiStream,
  ClientStream,
  Metadata,
  ServerStream,
  StreamOptions,
  StreamStatus,
} from './model';
import { codec, fromGrpcMetadata, toGrpcMetadata } from './transport';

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

/** One call of one method: its options and whether a reply could not be decoded. */
function attempt<I extends DescMessage, O extends DescMessage>(
  method: Method<I, O>,
  options: StreamOptions,
) {
  const { timeoutMs } = options;
  const state = {
    operation: method.path.slice(1),
    options,
    deadlineAt: timeoutMs === undefined ? undefined : performance.now() + timeoutMs,
    callOptions: timeoutMs === undefined ? {} : { deadline: Date.now() + timeoutMs },
    decoded: true,
    // The transport ends the call with INTERNAL; the checks must still see a decoding failure.
    decode: (bytes: Buffer) => {
      try {
        return method.decode(bytes);
      } catch (error) {
        state.decoded = false;
        throw error;
      }
    },
  };
  return state;
}

type Attempt = ReturnType<typeof attempt>;

/** What every kind shares: lifecycle, cancellation (own or by signal) and the final status. */
function lifecycle(call: Call, own: Attempt) {
  const { signal } = own.options;
  let headers: Metadata = {};
  let cancelled = false;
  let ended = false;
  const done = new Promise<StreamStatus>((resolve) => {
    call.on('metadata', (metadata: GrpcMetadata) => {
      headers = fromGrpcMetadata(metadata);
    });
    call.on('status', (terminal: StatusObject) => {
      ended = true;
      const ending = {
        status: { code: terminal.code, message: terminal.details },
        headers,
        trailers: fromGrpcMetadata(terminal.metadata),
        ...endedBy(terminal.code, { cancelled, deadlineAt: own.deadlineAt }),
      };
      resolve(streamStatus(own.operation, ending, own.decoded));
    });
  });
  // An error is reported by whoever reads or sends; this sink keeps a late one from being unhandled.
  call.on('error', () => {});
  const cancel = () => {
    // A status that arrived first stays the server's.
    if (!ended) cancelled = true;
    call.cancel();
  };
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  void done.then(() => signal?.removeEventListener('abort', cancel));
  return {
    done,
    cancel,
    isOver: () => ended || cancelled,
    dispose: async () => {
      cancel();
      await done;
    },
  };
}

type Lifecycle = ReturnType<typeof lifecycle>;

async function* messages<O>(readable: AsyncIterable<O>, state: Lifecycle): AsyncGenerator<O> {
  let finished = false;
  try {
    let cause: unknown;
    try {
      yield* readable;
    } catch (error) {
      cause = error;
    }
    finished = true;
    const ended = await state.done;
    // The transport reports a failure as an event: a reader that starts after it sees only the end.
    const failed = cause !== undefined || ended.status.code !== status.OK;
    // None when we cancelled it ourselves.
    if (failed && ended.endedBy !== 'caller') throw streamError(ended, cause);
  } finally {
    // Leaving the loop early is the caller cancelling.
    if (!finished) state.cancel();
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
  const own = attempt(method, options);
  const call = client.makeServerStreamRequest(
    method.path,
    method.encode,
    own.decode,
    input,
    toGrpcMetadata(options.metadata),
    own.callOptions,
  );
  const state = lifecycle(call, own);
  return {
    done: state.done,
    cancel: state.cancel,
    [Symbol.asyncIterator]: () => messages<MessageShape<O>>(call, state),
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
  const own = attempt(method, options);
  const call = client.makeClientStreamRequest(
    method.path,
    method.encode,
    own.decode,
    toGrpcMetadata(options.metadata),
    own.callOptions,
    (failure, value) =>
      failure || value === undefined ? settle?.reject(failure) : settle?.resolve(value),
  );
  const state = lifecycle(call, own);
  const send = sender<MessageInitShape<I>>(call, state.isOver);
  return {
    done: state.done,
    cancel: state.cancel,
    send,
    async finish() {
      call.end();
      return response.catch(async (cause: unknown) => {
        throw streamError(await state.done, cause);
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
  const own = attempt(method, options);
  const call = client.makeBidiStreamRequest(
    method.path,
    method.encode,
    own.decode,
    toGrpcMetadata(options.metadata),
    own.callOptions,
  );
  const state = lifecycle(call, own);
  return {
    done: state.done,
    cancel: state.cancel,
    send: sender<MessageInitShape<I>>(call, state.isOver),
    end: () =>
      new Promise<void>((resolve) => {
        call.once('finish', () => resolve());
        call.end();
      }),
    [Symbol.asyncIterator]: () => messages<MessageShape<O>>(call, state),
    [Symbol.asyncDispose]: state.dispose,
  };
}
