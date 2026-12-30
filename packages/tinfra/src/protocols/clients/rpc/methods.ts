import type {
  DescMethod,
  DescMethodBiDiStreaming,
  DescMethodClientStreaming,
  DescMethodServerStreaming,
  DescMethodUnary,
  DescService,
  Message,
} from '@bufbuild/protobuf';
import type { GenMessage } from '@bufbuild/protobuf/codegenv2';

/** Anything that finds a service by its full name: a `FileRegistry`, or a registry of generated code. */
export interface ServiceLookup {
  getService(typeName: string): DescService | undefined;
}

// The return types spell `GenMessage<Message & …>` out: behind a local alias, TypeScript cannot
// write them into a consumer's declarations (TS4094).

type Kind = DescMethod['methodKind'];

function lookup(registry: ServiceLookup, name: string, kind: Kind): DescMethod {
  const slash = name.lastIndexOf('/');
  const service = slash < 0 ? undefined : registry.getService(name.slice(0, slash));
  if (slash < 0) throw new TypeError(`Method name must be "package.Service/Method": ${name}`);
  if (!service) throw new Error(`Service not found for ${name}`);
  const method = service.methods.find((item) => item.name === name.slice(slash + 1));
  if (!method) throw new Error(`Method not found: ${name}`);
  if (method.methodKind !== kind) throw new Error(`${name} is ${method.methodKind}, not ${kind}`);
  return method;
}

/**
 * Finds a unary method of a descriptor registry and types its messages.
 *
 * @param registry - Where the service lives, for example `createFileRegistry(descriptorSet)`.
 * @param name - `package.Service/Method`, as on the wire.
 * @returns The method, ready for `client.bind` or `grpc.handle`; `I` and `O` are what you declare of the request and the reply.
 * @throws If the service or method does not exist, or the method is not unary.
 * @example
 * ```ts
 * const register = grpc.unary<{ name: string }, { accepted: boolean }>(registry, 'pkg.Registry/Register');
 * const { accepted } = await client.bind(register).call({ name: 'bot' });
 * ```
 */
export function unary<I extends object, O extends object>(
  registry: ServiceLookup,
  name: string,
): DescMethodUnary<GenMessage<Message & I>, GenMessage<Message & O>>;
export function unary(registry: ServiceLookup, name: string): DescMethod {
  return lookup(registry, name, 'unary');
}

/** Like {@link unary}, for a server-streaming method. */
export function serverStream<I extends object, O extends object>(
  registry: ServiceLookup,
  name: string,
): DescMethodServerStreaming<GenMessage<Message & I>, GenMessage<Message & O>>;
export function serverStream(registry: ServiceLookup, name: string): DescMethod {
  return lookup(registry, name, 'server_streaming');
}

/** Like {@link unary}, for a client-streaming method. */
export function clientStream<I extends object, O extends object>(
  registry: ServiceLookup,
  name: string,
): DescMethodClientStreaming<GenMessage<Message & I>, GenMessage<Message & O>>;
export function clientStream(registry: ServiceLookup, name: string): DescMethod {
  return lookup(registry, name, 'client_streaming');
}

/** Like {@link unary}, for a bidirectional-streaming method. */
export function bidiStream<I extends object, O extends object>(
  registry: ServiceLookup,
  name: string,
): DescMethodBiDiStreaming<GenMessage<Message & I>, GenMessage<Message & O>>;
export function bidiStream(registry: ServiceLookup, name: string): DescMethod {
  return lookup(registry, name, 'bidi_streaming');
}
