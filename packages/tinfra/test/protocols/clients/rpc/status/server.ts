import { once } from 'node:events';
import { createServer } from 'node:http2';
import type { ServerHttp2Stream } from 'node:http2';
import { gzipSync } from 'node:zlib';
import { create, createFileRegistry, fromBinary, toBinary } from '@bufbuild/protobuf';
import type { Message } from '@bufbuild/protobuf';
import { fileDesc, serviceDesc } from '@bufbuild/protobuf/codegenv2';
import type { GenMessage, GenService } from '@bufbuild/protobuf/codegenv2';
import {
  FieldDescriptorProto_Label as Label,
  FieldDescriptorProto_Type as Type,
  FileDescriptorProtoSchema,
  FileDescriptorSetSchema,
} from '@bufbuild/protobuf/wkt';
import { Metadata, Server, ServerCredentials, status } from '@grpc/grpc-js';
import type {
  ServerDuplexStream,
  ServerReadableStream,
  ServerUnaryCall,
  ServerWritableStream,
  StatusObject,
  UntypedServiceImplementation,
  sendUnaryData,
} from '@grpc/grpc-js';
import { grpc } from '../../../../../src/protocols/clients/rpc';

const field = (name: string, number: number, type: Type, extra: object = {}) => ({
  name,
  number,
  type,
  jsonName: name,
  label: Label.OPTIONAL,
  ...extra,
});
const method = (name: string, clientStreaming: boolean, serverStreaming: boolean) => ({
  name,
  inputType: '.fixture.status.Item',
  outputType: '.fixture.status.Item',
  clientStreaming,
  serverStreaming,
});
const file = create(FileDescriptorProtoSchema, {
  name: 'status.proto',
  package: 'fixture.status',
  syntax: 'proto3',
  messageType: [
    {
      name: 'Item',
      oneofDecl: [{ name: 'choice' }, { name: '_maybe' }],
      field: [
        field('command', 1, Type.STRING),
        field('big', 2, Type.INT64),
        field('maybe', 3, Type.INT32, { oneofIndex: 1, proto3Optional: true }),
        field('text', 4, Type.STRING, { oneofIndex: 0 }),
        field('count', 5, Type.INT64, { oneofIndex: 0 }),
        field('payload', 6, Type.BYTES),
      ],
    },
  ],
  service: [
    {
      name: 'Probe',
      method: [
        method('Get', false, false),
        method('Watch', false, true),
        method('Sum', true, false),
        method('Talk', true, true),
      ],
    },
  ],
});
const registry = createFileRegistry(create(FileDescriptorSetSchema, { file: [file] }));
const wire = (rpc: string) => `fixture.status.Probe/${rpc}`;

export interface Item {
  command: string;
  big: bigint;
  maybe?: number;
  choice: { case: 'text'; value: string } | { case: 'count'; value: bigint } | { case: undefined };
  payload: Uint8Array;
}

export const get = grpc.unary<Item, Item>(registry, wire('Get'));
export const watch = grpc.serverStream<Item, Item>(registry, wire('Watch'));
export const sum = grpc.clientStream<Item, Item>(registry, wire('Sum'));
export const talk = grpc.bidiStream<Item, Item>(registry, wire('Talk'));

type ItemDesc = GenMessage<Message<'fixture.status.Item'> & Item>;
export type Probe = GenService<{
  get: { methodKind: 'unary'; input: ItemDesc; output: ItemDesc };
  watch: { methodKind: 'server_streaming'; input: ItemDesc; output: ItemDesc };
}>;
/** The service as generated code declares it, typed by local method name. */
export const probe: Probe = serviceDesc(
  fileDesc(Buffer.from(toBinary(FileDescriptorProtoSchema, file)).toString('base64')),
  0,
);

export const oversized = () => new Uint8Array(5 * 1024 * 1024);

const failures: Record<string, { code: status; trailers?: boolean; headers?: boolean }> = {
  cancelled: { code: status.CANCELLED },
  deadline: { code: status.DEADLINE_EXCEEDED },
  unavailable: { code: status.UNAVAILABLE },
  'not-found': { code: status.NOT_FOUND, trailers: true },
  quota: { code: status.RESOURCE_EXHAUSTED, trailers: true },
  'quota-late': { code: status.RESOURCE_EXHAUSTED, trailers: true, headers: true },
  'quota-bare': { code: status.RESOURCE_EXHAUSTED },
  'quota-bare-late': { code: status.RESOURCE_EXHAUSTED, headers: true },
};

function failureOf(command: string) {
  const failure = failures[command];
  if (!failure) return undefined;
  const metadata = new Metadata();
  if (failure.trailers) metadata.set('x-reason', command);
  return { ...failure, error: { code: failure.code, details: command, metadata } };
}

const decode = (bytes: Buffer) => fromBinary(get.input, bytes);
const encode = (value: Partial<Item>) =>
  Buffer.from(toBinary(get.output, create(get.output, value)));

type Request = ReturnType<typeof decode>;
interface Writing {
  sendMetadata(metadata: Metadata): void;
}
type Send = (reply: Partial<Item>) => void;
type Fail = (error: Partial<StatusObject>) => void;

/** Answers by the `command` of the request; `work` counts the calls the service ran. */
function runner(work: string[]) {
  return (call: Writing, request: Request, send: Send, fail: Fail) => {
    work.push(request.command);
    const failure = failureOf(request.command);
    if (failure?.headers) call.sendMetadata(new Metadata());
    if (failure) return fail(failure.error);
    if (request.command === 'hang') return;
    send(request.command === 'big' ? { payload: oversized() } : request);
  };
}

function handlers(work: string[]): UntypedServiceImplementation {
  const run = runner(work);
  const single = (call: Writing, request: Request, callback: sendUnaryData<Partial<Item>>) =>
    run(
      call,
      request,
      (reply) => callback(null, reply),
      (error) => callback(error),
    );
  return {
    get: (call: ServerUnaryCall<Request, Partial<Item>>, callback: sendUnaryData<Partial<Item>>) =>
      single(call, call.request, callback),
    sum: (
      call: ServerReadableStream<Request, Partial<Item>>,
      callback: sendUnaryData<Partial<Item>>,
    ) => {
      let last = create(get.input);
      call.on('data', (message: Request) => (last = message));
      call.on('end', () => single(call, last, callback));
    },
    watch: (call: ServerWritableStream<Request, Partial<Item>>) => {
      // `hang` sends one message first, so that a reader has something to leave.
      if (call.request.command === 'hang') call.write(call.request);
      const send: Send = (reply) => {
        call.write(reply);
        call.end();
      };
      run(call, call.request, send, (error) => call.emit('error', error));
    },
    // Replies to every message, and once more after the client half-closed.
    talk: (call: ServerDuplexStream<Request, Partial<Item>>) => {
      call.on('data', (message: Request) =>
        run(
          call,
          message,
          (reply) => call.write(reply),
          (error) => call.emit('error', error),
        ),
      );
      call.on('end', () => {
        call.write({ command: 'after-half-close' });
        call.end();
      });
    },
  };
}

function definition(item: typeof get | typeof watch | typeof sum | typeof talk) {
  return {
    path: `/${wire(item.name)}`,
    requestStream: item.methodKind === 'client_streaming' || item.methodKind === 'bidi_streaming',
    responseStream: item.methodKind === 'server_streaming' || item.methodKind === 'bidi_streaming',
    requestSerialize: encode,
    requestDeserialize: decode,
    responseSerialize: encode,
    responseDeserialize: decode,
  };
}

/** A real grpc-js server of the fixture service. */
export async function serve(at = '127.0.0.1:0', credentials = ServerCredentials.createInsecure()) {
  const work: string[] = [];
  const server = new Server();
  server.addService(
    {
      get: definition(get),
      watch: definition(watch),
      sum: definition(sum),
      talk: definition(talk),
    },
    handlers(work),
  );
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync(at, credentials, (error, bound) => (error ? reject(error) : resolve(bound))),
  );
  return {
    address: `http://127.0.0.1:${port}`,
    port,
    work,
    close: async () => server.forceShutdown(),
  };
}

function frame(payload: Buffer, compressed: boolean) {
  const head = Buffer.alloc(5);
  head[0] = compressed ? 1 : 0;
  head.writeUInt32BE(payload.length, 1);
  return Buffer.concat([head, payload]);
}

/** Bytes that a server library refuses to send: a gzip reply and a status text that is not UTF-8. */
function answer(stream: ServerHttp2Stream, path: string) {
  const headers = { ':status': 200, 'content-type': 'application/grpc' };
  stream.resume();
  if (path.endsWith('/Sum')) {
    stream.respond(
      { ...headers, 'grpc-status': '3', 'grpc-message': '%FF%FE%zz', 'x-raw': 'kept' },
      { endStream: true },
    );
    return;
  }
  stream.respond({ ...headers, 'grpc-encoding': 'gzip' }, { waitForTrailers: true });
  stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
  stream.end(frame(gzipSync(encode({ payload: oversized() })), true));
}

export async function raw() {
  const server = createServer();
  server.on('stream', (stream: ServerHttp2Stream, headers) => {
    stream.on('error', () => {});
    answer(stream, String(headers[':path']));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  return { address: `http://127.0.0.1:${address.port}`, close: async () => void server.close() };
}
