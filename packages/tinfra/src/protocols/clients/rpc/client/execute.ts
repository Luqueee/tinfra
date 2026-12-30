import type {
  DescMessage,
  DescMethodUnary,
  MessageInitShape,
  MessageShape,
} from '@bufbuild/protobuf';
import { codec, transport } from './transport';
import type {
  Client,
  Interceptor,
  Metadata as GrpcMetadata,
  ServiceError,
  StatusObject,
} from '@grpc/grpc-js';
import { Effect } from 'effect';
import { fromGrpcMetadata, toGrpcMetadata } from './metadata';
import type { Metadata, UnaryOptions, UnaryResult } from './model';

function finish<O extends DescMessage>(
  output: O,
  state: {
    readonly headers: Metadata;
    readonly status: StatusObject;
    readonly error: ServiceError | null;
    readonly bytes: Buffer | undefined;
  },
): UnaryResult<MessageShape<O>> {
  const evidence = {
    headers: state.headers,
    trailers: fromGrpcMetadata(state.status.metadata),
    status: { code: state.status.code, message: state.status.details },
  };
  if (state.bytes === undefined)
    return { ...evidence, error: state.error ?? new Error('Missing unary response') };
  try {
    const data = codec().fromBinary(output, state.bytes);
    return state.error ? { ...evidence, error: state.error, data } : { ...evidence, data };
  } catch (cause) {
    const decodeError = new Error('Cannot decode unary response', { cause });
    return state.error
      ? { ...evidence, error: state.error, decodeError }
      : { ...evidence, error: decodeError };
  }
}

function captureResponse(capture: (bytes: Buffer) => void): Interceptor {
  const { InterceptingCall } = transport();
  return (callOptions, next) =>
    new InterceptingCall(next(callOptions), {
      start(metadata, _listener, forward) {
        forward(metadata, {
          onReceiveMessage(message: unknown, nextMessage: (value: unknown) => void) {
            if (Buffer.isBuffer(message)) capture(message);
            nextMessage(message);
          },
        });
      },
    });
}

function cancelled(headers: Metadata, cause: unknown): UnaryResult<never> {
  return {
    headers,
    trailers: {},
    status: { code: transport().status.CANCELLED, message: 'Cancelled' },
    error: new Error('Cancelled', { cause }),
  };
}

export async function execute<I extends DescMessage, O extends DescMessage>(
  client: Client,
  method: DescMethodUnary<I, O>,
  input: MessageInitShape<I>,
  options: UnaryOptions = {},
): Promise<UnaryResult<MessageShape<O>>> {
  let headers: Metadata = {};
  const program = Effect.callback<UnaryResult<MessageShape<O>>>((resume) => {
    let error: ServiceError | null = null;
    let bytes: Buffer | undefined;
    const { create, toBinary } = codec();
    const request = Buffer.from(toBinary(method.input, create(method.input, input)));
    const call = client.makeUnaryRequest(
      `/${method.parent.typeName}/${method.name}`,
      (value: Buffer) => value,
      (value: Buffer) => value,
      request,
      toGrpcMetadata(options.metadata),
      {
        ...(options.timeoutMs === undefined ? {} : { deadline: Date.now() + options.timeoutMs }),
        interceptors: [
          captureResponse((value) => {
            bytes = value;
          }),
        ],
      },
      (failure, value) => {
        error = failure;
        if (value !== undefined) bytes = value;
      },
    );
    call.on('metadata', (metadata: GrpcMetadata) => {
      headers = fromGrpcMetadata(metadata);
    });
    call.on('status', (terminal: StatusObject) => {
      resume(Effect.succeed(finish(method.output, { headers, status: terminal, error, bytes })));
    });
    return Effect.sync(() => call.cancel());
  });
  try {
    return await Effect.runPromise(
      program,
      options.signal ? { signal: options.signal } : undefined,
    );
  } catch (cause) {
    if (!options.signal?.aborted) throw cause;
    return cancelled(headers, cause);
  }
}
