import type { DescService } from '@bufbuild/protobuf';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { client } from './client';
import type { ClientSecurity, DescServices, GrpcServiceClient } from './client';

interface ManagedOptions<TEndpoint extends string> {
  readonly security: ClientSecurity;
  readonly endpoint?: TEndpoint;
}

/** Where the generated contract of a binding is; the runtime knows it when it makes the client. */
interface GeneratedContext {
  readonly binding: string;
  readonly outputRoot: string;
  readonly outputProject?: string;
}

function managed<TEndpoint extends string>(options: ManagedOptions<TEndpoint>) {
  const { endpoint: name, security } = options;
  const address = (outputs: Readonly<Record<string, string>>) => {
    const url = outputs[name ?? 'url'];
    if (url === undefined)
      throw new TypeError(`The gRPC client needs the output "${name ?? 'url'}"`);
    // A container publishes `host:port`: the security mode names the scheme.
    if (url.includes('://')) return url;
    return `${security.kind === 'tls' ? 'https' : 'http'}://${url}`;
  };
  // `NoInfer`: only the options name the endpoint, never the type that `bind` expects.
  const endpoint: { readonly protocol: 'grpc'; readonly name?: NoInfer<TEndpoint> } = {
    protocol: 'grpc',
    ...(name === undefined ? {} : { name }),
  };
  return { address, endpoint, security };
}

const isService = (target: DescService | DescServices): target is DescService =>
  Reflect.get(target, 'kind') === 'service';

/**
 * A managed client of a service descriptor, or of several under aliases, on an endpoint of the
 * bound resource that speaks `grpc`, `url` unless `endpoint` names another one.
 */
export function bind<
  const TService extends DescService | DescServices,
  const TEndpoint extends string = never,
>(
  service: TService,
  options: ManagedOptions<TEndpoint>,
): ((outputs: Readonly<Record<string, string>>) => Promise<GrpcServiceClient<TService>>) & {
  readonly endpoint: { readonly protocol: 'grpc'; readonly name?: NoInfer<TEndpoint> };
};
export function bind(service: DescService | DescServices, options: ManagedOptions<string>) {
  const { address, endpoint, security } = managed(options);
  const create = async (outputs: Readonly<Record<string, string>>) => {
    const baseUrl = address(outputs);
    return isService(service)
      ? client({ baseUrl, security, service })
      : client({ baseUrl, security, services: service });
  };
  return Object.assign(create, { endpoint });
}

function isContractModule(
  value: unknown,
  binding: string,
): value is { readonly contract: Readonly<Record<string, DescService>> } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'format' in value &&
    value.format === 1 &&
    'binding' in value &&
    value.binding === binding &&
    'contract' in value &&
    typeof value.contract === 'object'
  );
}

async function generatedService(context: GeneratedContext, name: string): Promise<DescService> {
  const { binding, outputRoot, outputProject = process.cwd() } = context;
  const file = resolve(outputProject, outputRoot, 'contracts', `${binding}.mjs`);
  const again = `Run tinfra generate ${binding}.`;
  await access(file).catch((cause: unknown) => {
    throw new Error(`Cannot read the generated contract of "${binding}" at ${file}. ${again}`, {
      cause,
    });
  });
  // Vite, not `import()`: the architecture rules refuse computed paths. A regenerated module loads anew.
  const { loadConfigFromFile } = await import('vite');
  const env = { command: 'serve', mode: 'test' } as const;
  const loaded = (await loadConfigFromFile(env, file, outputProject, 'silent'))?.config;
  if (!isContractModule(loaded, binding))
    throw new Error(`${file} is not the generated contract of "${binding}". ${again}`);
  const service = loaded.contract[name];
  if (service === undefined)
    throw new Error(
      `The generated contract of "${binding}" has no gRPC service "${name}"; it has ${Object.keys(loaded.contract).join(', ')}.`,
    );
  return service;
}

/**
 * A managed client of the service that `tinfra generate` writes from the descriptor `source` of the
 * binding, so the configuration imports nothing generated. The project view types it.
 */
export function bindGenerated<
  const TService extends string,
  const TEndpoint extends string = never,
>(
  options: ManagedOptions<TEndpoint> & { readonly service: TService },
): ((
  outputs: Readonly<Record<string, string>>,
  context: {
    readonly binding: string;
    readonly outputRoot: string;
    readonly outputProject?: string;
  },
) => Promise<{ readonly '~grpcService'?: TService }>) & {
  readonly endpoint: { readonly protocol: 'grpc'; readonly name?: NoInfer<TEndpoint> };
};
export function bindGenerated(options: ManagedOptions<string> & { readonly service: string }) {
  const { address, endpoint, security } = managed(options);
  const create = async (
    outputs: Readonly<Record<string, string>>,
    context: GeneratedContext,
  ): Promise<object> =>
    client({
      baseUrl: address(outputs),
      security,
      service: await generatedService(context, options.service),
    });
  return Object.assign(create, { endpoint });
}
