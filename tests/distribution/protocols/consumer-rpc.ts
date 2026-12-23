import type { importDescriptorSet, DescriptorImportError, DescriptorImportOptions } from 'tinfra';
import type {
  ArtifactInputs,
  checkArtifacts,
  writeArtifacts,
  writeNewArtifacts,
  generateClients,
} from 'tinfra';
import type {
  PortableRpcFile,
  PortableRpcContract,
  PortableRpcService,
  PortableRpcMethod,
  PortableRpcMessage,
  PortableRpcField,
  PortableRpcEnum,
  PortableRpcEnumValue,
  RpcScalarType,
} from 'tinfra';
import type {
  grpc,
  UnaryCallError,
  ClientSecurity,
  GrpcClient,
  GrpcClientOptions,
  Metadata,
  UnaryMethod,
  UnaryOptions,
  UnaryResult,
  UnaryStatus,
} from 'tinfra';
import type { ClientFactory } from 'tinfra';

type Equal<TActual, TExpected> = 0 extends 1 & TActual
  ? false
  : [TActual] extends [TExpected]
    ? [TExpected] extends [TActual]
      ? true
      : false
    : false;
type Assert<TValue extends true> = TValue;

export type RpcContractExports = [
  Assert<Equal<PortableRpcContract['files'][number], PortableRpcFile>>,
  Assert<Equal<PortableRpcContract['services'][number], PortableRpcService>>,
  Assert<Equal<PortableRpcService['methods'][number], PortableRpcMethod>>,
  Assert<Equal<PortableRpcContract['messages'][number], PortableRpcMessage>>,
  Assert<Equal<PortableRpcMessage['fields'][number], PortableRpcField>>,
  Assert<Equal<PortableRpcContract['enums'][number], PortableRpcEnum>>,
  Assert<Equal<PortableRpcEnum['values'][number], PortableRpcEnumValue>>,
  Assert<Equal<Extract<PortableRpcField['type'], { kind: 'scalar' }>['scalar'], RpcScalarType>>,
];
export type RpcCompilerExports = [
  Assert<Equal<Parameters<typeof importDescriptorSet>[1], DescriptorImportOptions>>,
  Assert<Equal<Awaited<ReturnType<typeof importDescriptorSet>>, PortableRpcContract>>,
  DescriptorImportError,
  Assert<Equal<Awaited<ReturnType<typeof generateClients>>, ArtifactInputs>>,
  Assert<Equal<Parameters<typeof checkArtifacts>[0], ArtifactInputs>>,
  Assert<Equal<Parameters<typeof writeArtifacts>[0], ArtifactInputs>>,
  Assert<
    Equal<typeof writeNewArtifacts, (plan: ArtifactInputs, directory: string) => Promise<void>>
  >,
];
export type RpcClientExports = [
  Assert<Equal<Parameters<typeof grpc.client>[0], GrpcClientOptions>>,
  Assert<Equal<ReturnType<typeof grpc.client>, GrpcClient>>,
  Assert<Equal<Parameters<ClientFactory<GrpcClient>>[0], Readonly<Record<string, string>>>>,
  Assert<Equal<ReturnType<ClientFactory<GrpcClient>>, Promise<GrpcClient>>>,
  Assert<Equal<GrpcClientOptions['security'], ClientSecurity>>,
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
  Assert<Equal<NonNullable<UnaryOptions['metadata']>, Metadata>>,
  Assert<Equal<UnaryResult<string>['status'], UnaryStatus>>,
  Assert<Equal<ReturnType<UnaryMethod<string, number>['result']>, Promise<UnaryResult<number>>>>,
  Assert<Equal<UnaryCallError['result'], UnaryResult<unknown>>>,
];
