import type {
  DescMessage,
  DescMethodUnary,
  MessageInitShape,
  MessageShape,
} from '@bufbuild/protobuf';
import type {
  Client,
  Interceptor,
  Metadata as GrpcMetadata,
  ServiceError,
  StatusObject,
} from '@grpc/grpc-js';
import { Effect } from 'effect';
import { endedBy, status, unaryResult } from './evidence';
import type { Body } from './evidence';
import type { Metadata, UnaryOptions, UnaryResult } from './model';
import { codec, fromGrpcMetadata, toGrpcMetadata, transport } from './transport';

function bodyOf(output: DescMessage, error: ServiceError | null, bytes: Buffer | undefined): Body {
  if (bytes === undefined) return { error: error ?? new Error('Missing unary response') };
  try {
    const data = codec().fromBinary(output, bytes);
    return error ? { error, data } : { data };
  } catch (cause) {
    const decodeError = new Error('Cannot decode unary response', { cause });
    return error ? { error, decodeError } : { error: decodeError };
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

type Response = { error: ServiceError | null; bytes: Buffer | undefined };

/** Sends the request; `response` fills as the transport reads, and is whole at `status`. */
function send<I extends DescMessage, O extends DescMessage>(
  client: Client,
  method: DescMethodUnary<I, O>,
  input: MessageInitShape<I>,
  options: UnaryOptions,
) {
  const response: Response = { error: null, bytes: undefined };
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
          response.bytes = value;
        }),
      ],
    },
    (failure, value) => {
      response.error = failure;
      if (value !== undefined) response.bytes = value;
    },
  );
  return { call, response };
}

export async function execute<I extends DescMessage, O extends DescMessage>(
  client: Client,
  method: DescMethodUnary<I, O>,
  input: MessageInitShape<I>,
  options: UnaryOptions = {},
): Promise<UnaryResult<MessageShape<O>>> {
  const operation = `${method.parent.typeName}/${method.name}`;
  const { timeoutMs, signal } = options;
  const deadlineAt = timeoutMs === undefined ? undefined : performance.now() + timeoutMs;
  let headers: Metadata = {};
  const program = Effect.callback<UnaryResult<MessageShape<O>>>((resume) => {
    const { call, response } = send(client, method, input, options);
    call.on('metadata', (metadata: GrpcMetadata) => {
      headers = fromGrpcMetadata(metadata);
    });
    call.on('status', (terminal: StatusObject) => {
      const ending = {
        status: { code: terminal.code, message: terminal.details },
        headers,
        trailers: fromGrpcMetadata(terminal.metadata),
        ...endedBy(terminal.code, { cancelled: false, deadlineAt }),
      };
      const body = bodyOf(method.output, response.error, response.bytes);
      resume(Effect.succeed(unaryResult(operation, ending, body)));
    });
    return Effect.sync(() => call.cancel());
  });
  try {
    return await Effect.runPromise(program, signal ? { signal } : undefined);
  } catch (cause) {
    if (!signal?.aborted) throw cause;
    const ending = {
      status: { code: status.CANCELLED, message: 'Cancelled' },
      headers,
      trailers: {},
      endedBy: 'caller' as const,
    };
    return unaryResult(operation, ending, { error: new Error('Cancelled', { cause }) });
  }
}
