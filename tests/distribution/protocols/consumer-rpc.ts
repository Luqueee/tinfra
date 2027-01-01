import type {
  grpc,
  DescServices,
  EndedBy,
  GrpcServiceClient,
  UnaryCallError,
  StreamCallError,
  ServerStream,
  ClientStream,
  BidiStream,
  StreamStatus,
  GrpcClient,
  GrpcClientOptions,
  Metadata,
  UnaryResult,
  UnaryStatus,
} from 'tinfra/protocols';
import type {
  importDescriptorSet,
  DescriptorImportError,
  DescriptorImportOptions,
  ArtifactInputs,
  artifacts,
  generateClients,
  PortableRpcContract,
  PortableRpcMethod,
} from 'tinfra/codegen';
import type { ClientFactory } from 'tinfra/adapters';

type Equal<TActual, TExpected> = 0 extends 1 & TActual
  ? false
  : [TActual] extends [TExpected]
    ? [TExpected] extends [TActual]
      ? true
      : false
    : false;
type Assert<TValue extends true> = TValue;

export type RpcContractExports = [
  Assert<Equal<PortableRpcContract['services'][number]['methods'][number], PortableRpcMethod>>,
];
export type RpcCompilerExports = [
  Assert<Equal<Parameters<typeof importDescriptorSet>[1], DescriptorImportOptions>>,
  Assert<Equal<Awaited<ReturnType<typeof importDescriptorSet>>, PortableRpcContract>>,
  DescriptorImportError,
  Assert<Equal<Awaited<ReturnType<typeof generateClients>>, ArtifactInputs>>,
  Assert<Equal<Parameters<typeof artifacts.check>[0], ArtifactInputs>>,
  Assert<Equal<Parameters<typeof artifacts.write>[0], ArtifactInputs>>,
  Assert<
    Equal<typeof artifacts.writeNew, (plan: ArtifactInputs, directory: string) => Promise<void>>
  >,
];
export type RpcClientExports = [
  Assert<Equal<Parameters<typeof grpc.client>[0], GrpcClientOptions>>,
  Assert<Equal<ReturnType<typeof grpc.client>, GrpcClient>>,
  Assert<Equal<Parameters<ClientFactory<GrpcClient>>[0], Readonly<Record<string, string>>>>,
  Assert<Equal<ReturnType<ClientFactory<GrpcClient>>, Promise<GrpcClient>>>,
  Assert<
    Equal<
      { socketPath: string; security: { kind: 'insecure' } } extends GrpcClientOptions
        ? true
        : false,
      true
    >
  >,
  Assert<
    Equal<
      {
        socketPath: string;
        baseUrl: string;
        security: { kind: 'insecure' };
      } extends GrpcClientOptions
        ? true
        : false,
      false
    >
  >,
  Assert<
    Equal<
      { socketPath: string; security: { kind: 'tls' } } extends GrpcClientOptions ? true : false,
      false
    >
  >,
  Assert<Equal<StreamStatus['headers'], Metadata>>,
  Assert<Equal<UnaryResult<string>['status'], UnaryStatus>>,
  Assert<Equal<UnaryCallError['result'], UnaryResult<unknown>>>,
];
export type RpcStreamExports = [
  Assert<Equal<StreamCallError['status'], { readonly code: number; readonly message: string }>>,
  Assert<Equal<Awaited<ServerStream<string>['done']>, StreamStatus>>,
  Assert<Equal<Parameters<ClientStream<string, number>['send']>, [message: string]>>,
  Assert<Equal<ReturnType<BidiStream<string, number>['end']>, Promise<void>>>,
];
type Service = DescServices[string];
export type RpcServiceExports = [
  Assert<Equal<EndedBy, 'caller' | 'deadline'>>,
  Assert<Equal<UnaryResult<string>['endedBy'], EndedBy | undefined>>,
  Assert<Equal<StreamStatus['endedBy'], EndedBy | undefined>>,
  Assert<Equal<(typeof grpc.status)['NOT_FOUND'], 5>>,
  // A consumer with `declaration: true` can name the managed factories and their clients.
  Assert<
    Equal<Awaited<ReturnType<ReturnType<typeof grpc.bind<Service>>>>, GrpcServiceClient<Service>>
  >,
  Assert<
    Equal<
      Awaited<ReturnType<ReturnType<typeof grpc.bindGenerated<'fixture.Tree'>>>>,
      { readonly '~grpcService'?: 'fixture.Tree' }
    >
  >,
  // One view per test, on the same channel.
  Assert<
    Equal<ReturnType<ReturnType<typeof grpc.bind<Service>>['scoped']>, GrpcServiceClient<Service>>
  >,
];
