import type { Readable } from 'node:stream';
import { create, fromBinary, toBinary } from '@bufbuild/protobuf';
import type { DescMethod } from '@bufbuild/protobuf';
import type {
  ServerDuplexStream,
  ServerReadableStream,
  ServerUnaryCall,
  ServerWritableStream,
  sendUnaryData,
} from '@grpc/grpc-js';
import { fromGrpcMetadata } from '../client';
import { GrpcStatusError, statusOf } from './status';
import type { CallContext, HandlerFunction, RecordedCall, ServerWriter } from './model';

type Any = ServerUnaryCall<unknown, unknown>;
interface Cancellable {
  metadata: Any['metadata'];
  getDeadline: Any['getDeadline'];
  on(event: 'cancelled', listener: () => void): unknown;
}

export interface Recorder {
  readonly calls: RecordedCall[];
  readonly changed: Set<() => void>;
}

function begin(recorder: Recorder, method: DescMethod, call: Cancellable, handled: boolean) {
  const abort = new AbortController();
  call.on('cancelled', () => abort.abort());
  const context: CallContext = {
    metadata: fromGrpcMetadata(call.metadata),
    deadline: Number(call.getDeadline()),
    signal: abort.signal,
  };
  const record: RecordedCall = {
    method: `${method.parent.typeName}/${method.name}`,
    metadata: context.metadata,
    handled,
    status: undefined,
  };
  recorder.calls.push(record);
  const finish = (code: number, message: string) => {
    record.status = { code, message };
    for (const listener of recorder.changed) listener();
  };
  return { context, finish, abort };
}

function writer(call: {
  write(message: unknown, callback: (error?: Error | null) => void): boolean;
}): ServerWriter<unknown> {
  return {
    send: (message) =>
      new Promise<void>((resolve, reject) => {
        call.write(message, (error) => (error ? reject(error) : resolve()));
      }),
  };
}

/** The requests of a call as an iterable that does not destroy the stream when the loop ends: the status still has to go out. */
function incoming(stream: Readable): AsyncIterable<unknown> {
  return { [Symbol.asyncIterator]: () => stream.iterator({ destroyOnReturn: false }) };
}

type Begun = ReturnType<typeof begin>;
type Failure = { readonly code: number; readonly details: string };

/** Runs one call: its failure becomes a status and its end is recorded. */
async function settle(
  begun: Begun,
  body: () => Promise<void>,
  fail: (failure: Failure) => void,
): Promise<boolean> {
  try {
    await body();
    begun.finish(0, 'OK');
    return true;
  } catch (error) {
    const failure = statusOf(error);
    begun.finish(failure.code, failure.details);
    fail(failure);
    return false;
  }
}

/** Calls a handler of any kind with what the transport read. */
function invoke(run: HandlerFunction, ...args: unknown[]): unknown {
  const result: unknown = Reflect.apply(run, undefined, args);
  return result;
}

type Recording = (target: Cancellable) => Begun;

function unaryImplementation(run: HandlerFunction, record: Recording) {
  return (target: Any, callback: sendUnaryData<unknown>) => {
    const begun = record(target);
    let reply: unknown;
    void settle(
      begun,
      async () => {
        reply = await invoke(run, target.request, begun.context);
      },
      (failure) => callback(failure),
    ).then((ok) => (ok ? callback(null, reply) : undefined));
  };
}

function clientStreamImplementation(run: HandlerFunction, record: Recording) {
  return (target: ServerReadableStream<unknown, unknown>, callback: sendUnaryData<unknown>) => {
    const begun = record(target);
    let reply: unknown;
    void settle(
      begun,
      async () => {
        reply = await invoke(run, incoming(target), begun.context);
      },
      (failure) => callback(failure),
    ).then((ok) => (ok ? callback(null, reply) : undefined));
  };
}

function serverStreamImplementation(run: HandlerFunction, record: Recording) {
  return (target: ServerWritableStream<unknown, unknown>) => {
    const begun = record(target);
    void settle(
      begun,
      async () => {
        await invoke(run, target.request, writer(target), begun.context);
        target.end();
      },
      (failure) => target.emit('error', failure),
    );
  };
}

function bidiImplementation(run: HandlerFunction, record: Recording) {
  return (target: ServerDuplexStream<unknown, unknown>) => {
    const begun = record(target);
    void settle(
      begun,
      async () => {
        await invoke(run, incoming(target), writer(target), begun.context);
        target.end();
      },
      (failure) => target.emit('error', failure),
    );
  };
}

export function implementation(
  method: DescMethod,
  run: HandlerFunction | undefined,
  recorder: Recorder,
) {
  const record: Recording = (target) => begin(recorder, method, target, run !== undefined);
  const handler: HandlerFunction =
    run ??
    (() => Promise.reject(new GrpcStatusError(12, `Method not implemented: ${method.name}`)));
  if (method.methodKind === 'unary') return unaryImplementation(handler, record);
  if (method.methodKind === 'client_streaming') return clientStreamImplementation(handler, record);
  if (method.methodKind === 'server_streaming') return serverStreamImplementation(handler, record);
  return bidiImplementation(handler, record);
}

/** A message init from what the handler produced. */
function init(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function definition(method: DescMethod) {
  const kind = method.methodKind;
  return {
    path: `/${method.parent.typeName}/${method.name}`,
    requestStream: kind === 'client_streaming' || kind === 'bidi_streaming',
    responseStream: kind === 'server_streaming' || kind === 'bidi_streaming',
    requestSerialize: (value: unknown) =>
      Buffer.from(toBinary(method.input, create(method.input, init(value)))),
    requestDeserialize: (bytes: Buffer): unknown => fromBinary(method.input, bytes),
    responseSerialize: (value: unknown) =>
      Buffer.from(toBinary(method.output, create(method.output, init(value)))),
    responseDeserialize: (bytes: Buffer): unknown => fromBinary(method.output, bytes),
  };
}
