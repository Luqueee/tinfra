import type { DescService } from '@bufbuild/protobuf';
import type { UntypedServiceImplementation } from '@grpc/grpc-js';
import { serverTransport } from '../client';
import { definition, implementation } from './implementation';
import type { Recorder } from './implementation';
import type { GrpcServeOptions, GrpcServer, Handler, RecordedCall } from './model';

function bindPort(
  server: InstanceType<ReturnType<typeof serverTransport>['Server']>,
  port: number,
) {
  return new Promise<number>((resolve, reject) => {
    server.bindAsync(
      `127.0.0.1:${port}`,
      serverTransport().ServerCredentials.createInsecure(),
      (error, bound) => (error ? reject(error) : resolve(bound)),
    );
  });
}

function register(
  server: InstanceType<ReturnType<typeof serverTransport>['Server']>,
  handlers: readonly Handler[],
  recorder: Recorder,
) {
  const runs = new Map(handlers.map((item) => [item.method, item.run]));
  const services = new Set<DescService>(handlers.map((item) => item.method.parent));
  for (const service of services) {
    const definitions: Record<string, ReturnType<typeof definition>> = {};
    const implementations: UntypedServiceImplementation = {};
    for (const method of service.methods) {
      definitions[method.name] = definition(method);
      implementations[method.name] = implementation(method, runs.get(method), recorder);
    }
    server.addService(definitions, implementations);
  }
}

/**
 * Starts a gRPC server on 127.0.0.1 inside the test process, answering the given methods.
 * Methods of the same services without a handler answer `UNIMPLEMENTED` and are recorded.
 *
 * @param handlers - Handlers from `grpc.handle`; at least one.
 * @param options - Optional fixed port.
 * @returns The running server; `await using` closes it.
 * @example
 * ```ts
 * await using peer = await grpc.serve([grpc.handle(register, () => ({ accepted: true }))]);
 * await using client = grpc.client({ baseUrl: peer.address, security: { kind: 'insecure' }, service: Registry });
 * ```
 */
export async function serve(
  handlers: readonly Handler[],
  options: GrpcServeOptions = {},
): Promise<GrpcServer> {
  if (handlers.length === 0) throw new TypeError('grpc.serve needs at least one handler');
  const recorder: Recorder = { calls: [], changed: new Set() };
  const server = new (serverTransport().Server)();
  register(server, handlers, recorder);
  const port = await bindPort(server, options.port ?? 0);
  let closed: Promise<void> | undefined;
  const close = () => {
    closed ??= new Promise<void>((resolve) => {
      server.tryShutdown(() => resolve());
      setTimeout(() => server.forceShutdown(), 1000).unref();
    });
    return closed;
  };
  return {
    address: `http://127.0.0.1:${port}`,
    calls: recorder.calls,
    waitFor: (predicate, waitOptions) =>
      new Promise<RecordedCall>((resolve, reject) => {
        const find = () =>
          recorder.calls.find((call) => call.status !== undefined && predicate(call));
        const timer = setTimeout(() => {
          recorder.changed.delete(check);
          reject(new Error('Timed out waiting for a gRPC call'));
        }, waitOptions?.timeoutMs ?? 5000);
        const check = () => {
          const found = find();
          if (!found) return;
          clearTimeout(timer);
          recorder.changed.delete(check);
          resolve(found);
        };
        recorder.changed.add(check);
        check();
      }),
    close,
    [Symbol.asyncDispose]: close,
  };
}
